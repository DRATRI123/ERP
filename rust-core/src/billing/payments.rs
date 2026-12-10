//! Payments: receipts from customers, payments to suppliers, refunds, split and partial
//! payments, advances and allocation to documents.
//!
//! A payment is posted to the party's receivable/payable account when it is recorded;
//! allocation to documents only tracks which bills it settles. Unallocated money is an
//! advance. Payment verification (UPI, cards) is manual: nothing here talks to a gateway.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use super::doctypes;
use crate::accounting::{self, code, Posting};
use crate::error::{CoreError, CoreResult};
use crate::masters::parties;
use crate::models::money::Paise;
use crate::models::{audit, b2i, new_id, now};
use crate::validation as v;

pub const MODES: [&str; 6] = ["cash", "upi", "bank", "card", "cheque", "other"];

#[derive(Debug, Deserialize, Serialize, Clone, Default)]
pub struct PaymentSplit {
    pub mode: String,
    pub amount: Paise,
    #[serde(default)]
    pub reference: Option<String>,
}

#[derive(Debug, Deserialize, Clone)]
pub struct Allocation {
    pub document_id: String,
    pub amount: Paise,
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub struct PaymentInput {
    pub party_id: Option<String>,
    /// "in" (money received) or "out" (money paid)
    pub direction: String,
    pub date: String,
    pub amount: Paise,
    pub mode: String,
    pub reference: Option<String>,
    pub notes: Option<String>,
    /// Explicit allocations; when empty and `auto_allocate` is set, the oldest open bills are settled first.
    pub allocations: Vec<Allocation>,
    pub auto_allocate: bool,
    pub client_ref: Option<String>,
}

fn validate_mode(mode: &str) -> CoreResult<()> {
    if MODES.contains(&mode) {
        Ok(())
    } else {
        Err(CoreError::field(
            "mode",
            "Payment mode must be cash, upi, bank, card, cheque or other",
        ))
    }
}

/// Which control account a document's payments settle.
fn doc_account(doc_type: &str) -> &'static str {
    match doctypes::spec(doc_type).map(|s| s.side) {
        Ok(doctypes::Side::Purchase) => code::PAYABLE,
        _ => code::RECEIVABLE,
    }
}

#[allow(clippy::too_many_arguments)]
fn post_payment(
    conn: &Connection,
    business_id: &str,
    payment_id: &str,
    party: Option<&str>,
    direction: &str,
    account: &str,
    mode: &str,
    amount: Paise,
    date: &str,
    narration: &str,
) -> CoreResult<()> {
    let money = accounting::money_account(mode);
    let mut p = Posting::new();
    if direction == "in" {
        p.debit(money, None, amount).credit(account, party, amount);
    } else {
        p.debit(account, party, amount).credit(money, None, amount);
    }
    p.post(
        conn,
        business_id,
        date,
        "payment",
        Some(payment_id),
        narration,
    )?;
    Ok(())
}

struct OpenDoc {
    id: String,
    number: String,
    doc_type: String,
    party_id: Option<String>,
    balance_due: Paise,
    status: String,
}

fn open_doc(conn: &Connection, business_id: &str, id: &str) -> CoreResult<OpenDoc> {
    conn.query_row(
        "SELECT id, number, doc_type, party_id, balance_due, status FROM documents WHERE id = ?1 AND business_id = ?2",
        params![id, business_id],
        |r| Ok(OpenDoc { id: r.get(0)?, number: r.get(1)?, doc_type: r.get(2)?, party_id: r.get(3)?, balance_due: r.get(4)?, status: r.get(5)? }),
    )
    .optional()?
    .ok_or_else(|| CoreError::NotFound("Document not found".into()))
}

fn check_allocation(
    doc: &OpenDoc,
    party: Option<&str>,
    direction: &str,
    amount: Paise,
) -> CoreResult<()> {
    let spec = doctypes::spec(&doc.doc_type)?;
    if spec.payment_direction != Some(direction) {
        return Err(CoreError::validation(format!(
            "{} {} cannot take a payment of this direction",
            spec.title, doc.number
        )));
    }
    if doc.status != "final" {
        return Err(CoreError::validation(format!(
            "{} is cancelled",
            doc.number
        )));
    }
    if doc.party_id.as_deref() != party {
        return Err(CoreError::validation(format!(
            "{} belongs to another party",
            doc.number
        )));
    }
    if amount <= 0 || amount > doc.balance_due {
        return Err(CoreError::validation(format!(
            "{}: allocation must be between ₹0.01 and the balance due",
            doc.number
        )));
    }
    Ok(())
}

fn insert_allocation(
    conn: &Connection,
    payment_id: &str,
    document_id: &str,
    amount: Paise,
) -> CoreResult<()> {
    conn.execute(
        "INSERT INTO payment_allocations (id, payment_id, document_id, amount, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![new_id(), payment_id, document_id, amount, now()],
    )?;
    Ok(())
}

/// Recalculate a document's amount paid and balance from its live allocations.
pub fn refresh_document(conn: &Connection, document_id: &str) -> CoreResult<()> {
    conn.execute(
        "UPDATE documents SET
            amount_paid = coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments p ON p.id = a.payment_id
                                     WHERE a.document_id = documents.id AND a.released_at IS NULL AND p.status = 'active'), 0),
            updated_at = ?2
          WHERE id = ?1",
        params![document_id, now()],
    )?;
    conn.execute(
        "UPDATE documents SET balance_due = CASE WHEN status = 'cancelled' THEN 0 ELSE grand_total - amount_paid END WHERE id = ?1",
        [document_id],
    )?;
    Ok(())
}

/// A payment taken while the document is being created (split payments are several calls).
pub(crate) fn record_for_document(
    conn: &Connection,
    business_id: &str,
    document_id: &str,
    party: Option<&str>,
    direction: &str,
    date: &str,
    split: &PaymentSplit,
) -> CoreResult<String> {
    validate_mode(&split.mode)?;
    if split.amount <= 0 {
        return Err(CoreError::field(
            "payments",
            "Payment amount must be more than zero",
        ));
    }
    let doc = open_doc(conn, business_id, document_id)?;
    let account = doc_account(&doc.doc_type);
    let id = new_id();
    conn.execute(
        "INSERT INTO payments (id, business_id, party_id, direction, payment_date, amount, mode, reference, is_refund, created_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
        params![id, business_id, party, direction, date, split.amount, split.mode, v::opt_text("reference", &split.reference, 80)?,
                b2i(is_refund(direction, account)), now()],
    )?;
    insert_allocation(conn, &id, document_id, split.amount)?;
    post_payment(
        conn,
        business_id,
        &id,
        party,
        direction,
        account,
        &split.mode,
        split.amount,
        date,
        &format!("Payment for {} ({})", doc.number, split.mode),
    )?;
    Ok(id)
}

fn is_refund(direction: &str, account: &str) -> bool {
    (direction == "in" && account == code::PAYABLE)
        || (direction == "out" && account == code::RECEIVABLE)
}

/// Record a payment against a party, optionally allocating it to documents.
pub fn record(conn: &Connection, business_id: &str, input: &PaymentInput) -> CoreResult<Payment> {
    if let Some(cref) = input.client_ref.as_deref().filter(|s| !s.is_empty()) {
        let existing: Option<String> = conn
            .query_row(
                "SELECT id FROM payments WHERE business_id = ?1 AND client_ref = ?2",
                params![business_id, cref],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(id) = existing {
            return get(conn, business_id, &id);
        }
    }
    if input.direction != "in" && input.direction != "out" {
        return Err(CoreError::field("direction", "Direction must be in or out"));
    }
    validate_mode(&input.mode)?;
    if input.amount <= 0 {
        return Err(CoreError::field("amount", "Amount must be more than zero"));
    }
    let date = v::parse_date("date", &input.date)?.to_string();
    let party = match input.party_id.as_deref().filter(|s| !s.is_empty()) {
        Some(pid) => Some(parties::get(conn, business_id, pid)?),
        None => None,
    };
    let party_id = party.as_ref().map(|p| p.id.as_str());
    if party.is_none() && input.allocations.is_empty() {
        return Err(CoreError::field(
            "party_id",
            "Choose a customer or supplier",
        ));
    }

    // Work out allocations.
    let mut allocations: Vec<(OpenDoc, Paise)> = Vec::new();
    for a in &input.allocations {
        let doc = open_doc(conn, business_id, &a.document_id)?;
        check_allocation(&doc, party_id, &input.direction, a.amount)?;
        allocations.push((doc, a.amount));
    }
    if input.allocations.is_empty() && input.auto_allocate && party.is_some() {
        let mut remaining = input.amount;
        for doc in open_documents(
            conn,
            business_id,
            party_id.unwrap_or_default(),
            &input.direction,
        )? {
            if remaining == 0 {
                break;
            }
            let amt = remaining.min(doc.balance_due);
            remaining -= amt;
            allocations.push((doc, amt));
        }
    }
    let allocated: Paise = allocations.iter().map(|a| a.1).sum();
    if allocated > input.amount {
        return Err(CoreError::field(
            "allocations",
            "Allocations add up to more than the payment",
        ));
    }
    let accounts: std::collections::BTreeSet<&str> = allocations
        .iter()
        .map(|(d, _)| doc_account(&d.doc_type))
        .collect();
    if accounts.len() > 1 {
        return Err(CoreError::field(
            "allocations",
            "One payment cannot settle both sales and purchase documents",
        ));
    }
    let account = match accounts.into_iter().next() {
        Some(a) => a,
        None => match party.as_ref().map(|p| p.kind.as_str()) {
            Some("supplier") => code::PAYABLE,
            Some("customer") => code::RECEIVABLE,
            _ => {
                if input.direction == "in" {
                    code::RECEIVABLE
                } else {
                    code::PAYABLE
                }
            }
        },
    };

    let tx = crate::database::Tx::begin(conn)?;
    let id = new_id();
    tx.execute(
        "INSERT INTO payments (id, business_id, party_id, direction, payment_date, amount, mode, reference, notes, is_refund, client_ref, created_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
        params![id, business_id, party_id, input.direction, date, input.amount, input.mode,
                v::opt_text("reference", &input.reference, 80)?, v::opt_text("notes", &input.notes, 500)?,
                b2i(is_refund(&input.direction, account)), input.client_ref.as_deref().filter(|s| !s.is_empty()), now()],
    )?;
    for (doc, amt) in &allocations {
        insert_allocation(&tx, &id, &doc.id, *amt)?;
    }
    let who = party
        .as_ref()
        .map(|p| p.name.clone())
        .unwrap_or_else(|| "walk-in".into());
    post_payment(
        &tx,
        business_id,
        &id,
        party_id,
        &input.direction,
        account,
        &input.mode,
        input.amount,
        &date,
        &format!(
            "{} {} — {}",
            if input.direction == "in" {
                "Received from"
            } else {
                "Paid to"
            },
            who,
            input.mode
        ),
    )?;
    for (doc, _) in &allocations {
        refresh_document(&tx, &doc.id)?;
    }
    audit(
        &tx,
        Some(business_id),
        "payment",
        &id,
        "create",
        &format!("{} {} {}", input.direction, input.amount, input.mode),
    )?;
    tx.commit()?;
    get(conn, business_id, &id)
}

fn open_documents(
    conn: &Connection,
    business_id: &str,
    party_id: &str,
    direction: &str,
) -> CoreResult<Vec<OpenDoc>> {
    let mut stmt = conn.prepare(
        "SELECT id, number, doc_type, party_id, balance_due, status FROM documents
          WHERE business_id = ?1 AND party_id = ?2 AND status = 'final' AND balance_due > 0
          ORDER BY doc_date, created_at",
    )?;
    let rows = stmt.query_map(params![business_id, party_id], |r| {
        Ok(OpenDoc {
            id: r.get(0)?,
            number: r.get(1)?,
            doc_type: r.get(2)?,
            party_id: r.get(3)?,
            balance_due: r.get(4)?,
            status: r.get(5)?,
        })
    })?;
    let docs: Vec<OpenDoc> = rows.collect::<Result<_, _>>()?;
    Ok(docs
        .into_iter()
        .filter(|d| {
            doctypes::spec(&d.doc_type)
                .map(|s| s.payment_direction == Some(direction))
                .unwrap_or(false)
        })
        .collect())
}

/// Allocate the unallocated part of an existing payment (an advance) to documents.
pub fn allocate(
    conn: &Connection,
    business_id: &str,
    payment_id: &str,
    allocations: &[Allocation],
) -> CoreResult<Payment> {
    let p = get(conn, business_id, payment_id)?;
    if p.status != "active" {
        return Err(CoreError::validation("This payment is void"));
    }
    let total: Paise = allocations.iter().map(|a| a.amount).sum();
    if total > p.unallocated {
        return Err(CoreError::field(
            "allocations",
            "Allocations are more than the unallocated amount",
        ));
    }
    let tx = crate::database::Tx::begin(conn)?;
    for a in allocations {
        let doc = open_doc(&tx, business_id, &a.document_id)?;
        check_allocation(&doc, p.party_id.as_deref(), &p.direction, a.amount)?;
        let account = doc_account(&doc.doc_type);
        if is_refund(&p.direction, account) != p.is_refund {
            return Err(CoreError::validation(format!(
                "{} is on the other side of the books from this payment",
                doc.number
            )));
        }
        insert_allocation(&tx, payment_id, &doc.id, a.amount)?;
        refresh_document(&tx, &doc.id)?;
    }
    audit(
        &tx,
        Some(business_id),
        "payment",
        payment_id,
        "allocate",
        &total.to_string(),
    )?;
    tx.commit()?;
    get(conn, business_id, payment_id)
}

/// Void a payment: its posting is reversed and its allocations released.
pub fn void(
    conn: &Connection,
    business_id: &str,
    payment_id: &str,
    reason: &str,
    date: &str,
) -> CoreResult<Payment> {
    let p = get(conn, business_id, payment_id)?;
    if p.status != "active" {
        return Err(CoreError::Conflict("This payment is already void".into()));
    }
    let reason = v::require_text("reason", reason, 500)?;
    let date = v::parse_date("date", date)?.to_string();
    let tx = crate::database::Tx::begin(conn)?;
    tx.execute(
        "UPDATE payments SET status = 'void', void_reason = ?2 WHERE id = ?1",
        params![payment_id, reason],
    )?;
    tx.execute(
        "UPDATE payment_allocations SET released_at = ?2, release_reason = 'payment voided' WHERE payment_id = ?1 AND released_at IS NULL",
        params![payment_id, now()],
    )?;
    accounting::reverse_source(
        &tx,
        business_id,
        "payment",
        payment_id,
        &date,
        &format!("Void payment: {reason}"),
    )?;
    for a in &p.allocations {
        refresh_document(&tx, &a.document_id)?;
    }
    audit(
        &tx,
        Some(business_id),
        "payment",
        payment_id,
        "void",
        &reason,
    )?;
    tx.commit()?;
    get(conn, business_id, payment_id)
}

#[derive(Debug, Serialize, Clone)]
pub struct AllocationView {
    pub document_id: String,
    pub number: String,
    pub doc_type: String,
    pub amount: Paise,
    pub released: bool,
}

#[derive(Debug, Serialize, Clone)]
pub struct Payment {
    pub id: String,
    pub party_id: Option<String>,
    pub party_name: Option<String>,
    pub direction: String,
    pub date: String,
    pub amount: Paise,
    pub mode: String,
    pub reference: Option<String>,
    pub notes: Option<String>,
    pub is_refund: bool,
    pub status: String,
    pub void_reason: Option<String>,
    pub created_at: String,
    pub unallocated: Paise,
    pub allocations: Vec<AllocationView>,
}

const PAY_COLUMNS: &str = "p.id, p.party_id, pa.name, p.direction, p.payment_date, p.amount, p.mode, p.reference, p.notes,
    p.is_refund, p.status, p.void_reason, p.created_at,
    p.amount - coalesce((SELECT sum(a.amount) FROM payment_allocations a WHERE a.payment_id = p.id AND a.released_at IS NULL), 0)";

fn from_row(r: &rusqlite::Row) -> rusqlite::Result<Payment> {
    let status: String = r.get(10)?;
    let unalloc: Paise = r.get(13)?;
    Ok(Payment {
        id: r.get(0)?,
        party_id: r.get(1)?,
        party_name: r.get(2)?,
        direction: r.get(3)?,
        date: r.get(4)?,
        amount: r.get(5)?,
        mode: r.get(6)?,
        reference: r.get(7)?,
        notes: r.get(8)?,
        is_refund: r.get(9)?,
        unallocated: if status == "active" { unalloc } else { 0 },
        status,
        void_reason: r.get(11)?,
        created_at: r.get(12)?,
        allocations: Vec::new(),
    })
}

pub fn get(conn: &Connection, business_id: &str, id: &str) -> CoreResult<Payment> {
    let mut p = conn
        .query_row(
            &format!("SELECT {PAY_COLUMNS} FROM payments p LEFT JOIN parties pa ON pa.id = p.party_id WHERE p.id = ?1 AND p.business_id = ?2"),
            params![id, business_id],
            from_row,
        )
        .optional()?
        .ok_or_else(|| CoreError::NotFound("Payment not found".into()))?;
    let mut stmt = conn.prepare(
        "SELECT a.document_id, d.number, d.doc_type, a.amount, a.released_at IS NOT NULL
           FROM payment_allocations a JOIN documents d ON d.id = a.document_id WHERE a.payment_id = ?1 ORDER BY a.created_at",
    )?;
    let rows = stmt.query_map([id], |r| {
        Ok(AllocationView {
            document_id: r.get(0)?,
            number: r.get(1)?,
            doc_type: r.get(2)?,
            amount: r.get(3)?,
            released: r.get(4)?,
        })
    })?;
    p.allocations = rows.collect::<Result<_, _>>()?;
    Ok(p)
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub struct PaymentQuery {
    pub party_id: Option<String>,
    pub document_id: Option<String>,
    pub direction: Option<String>,
    pub mode: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
    pub include_void: bool,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

pub fn list(conn: &Connection, business_id: &str, q: &PaymentQuery) -> CoreResult<Vec<Payment>> {
    let sql = format!(
        "SELECT {PAY_COLUMNS} FROM payments p LEFT JOIN parties pa ON pa.id = p.party_id
          WHERE p.business_id = ?1 AND (?2 IS NULL OR p.party_id = ?2)
            AND (?3 IS NULL OR p.id IN (SELECT payment_id FROM payment_allocations WHERE document_id = ?3))
            AND (?4 IS NULL OR p.direction = ?4) AND (?5 IS NULL OR p.mode = ?5)
            AND (?6 IS NULL OR p.payment_date >= ?6) AND (?7 IS NULL OR p.payment_date <= ?7)
            AND (?8 = 1 OR p.status = 'active')
          ORDER BY p.payment_date DESC, p.created_at DESC LIMIT ?9 OFFSET ?10"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(
        params![
            business_id,
            q.party_id,
            q.document_id,
            q.direction,
            q.mode,
            q.from,
            q.to,
            b2i(q.include_void),
            q.limit.unwrap_or(50).clamp(1, 500),
            q.offset.unwrap_or(0).max(0)
        ],
        from_row,
    )?;
    Ok(rows.collect::<Result<_, _>>()?)
}
