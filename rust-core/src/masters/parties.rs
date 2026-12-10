//! Customers and suppliers ("parties").

use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

use crate::accounting::{self, code, Posting};
use crate::error::{CoreError, CoreResult};
use crate::models::money::Paise;
use crate::models::{audit, new_id, now, today};
use crate::validation as v;

#[derive(Debug, Deserialize, Default, Clone)]
#[serde(default)]
pub struct PartyInput {
    pub kind: String,
    pub name: String,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub state_code: Option<String>,
    pub pincode: Option<String>,
    pub gstin: Option<String>,
    pub customer_type: Option<String>,
    /// positive: party owes us; negative: we owe the party. Only used on create.
    pub opening_balance: Paise,
    pub credit_limit: Paise,
    pub credit_days: i64,
    pub notes: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct Party {
    pub id: String,
    pub business_id: String,
    pub kind: String,
    pub name: String,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub state_code: Option<String>,
    pub pincode: Option<String>,
    pub gstin: Option<String>,
    pub customer_type: String,
    pub opening_balance: Paise,
    pub credit_limit: Paise,
    pub credit_days: i64,
    pub notes: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub archived_at: Option<String>,
    /// Current net balance from the books: positive = receivable, negative = payable.
    pub balance: Paise,
}

const COLUMNS: &str = "p.id, p.business_id, p.kind, p.name, p.phone, p.email, p.address, p.city, p.state_code, p.pincode,
    p.gstin, p.customer_type, p.opening_balance, p.credit_limit, p.credit_days, p.notes, p.created_at, p.updated_at,
    p.archived_at,
    coalesce((SELECT sum(l.debit - l.credit) FROM journal_lines l
               WHERE l.party_id = p.id AND l.account_code IN ('1100', '2000')), 0) AS balance";

fn from_row(r: &Row) -> rusqlite::Result<Party> {
    Ok(Party {
        id: r.get(0)?,
        business_id: r.get(1)?,
        kind: r.get(2)?,
        name: r.get(3)?,
        phone: r.get(4)?,
        email: r.get(5)?,
        address: r.get(6)?,
        city: r.get(7)?,
        state_code: r.get(8)?,
        pincode: r.get(9)?,
        gstin: r.get(10)?,
        customer_type: r.get(11)?,
        opening_balance: r.get(12)?,
        credit_limit: r.get(13)?,
        credit_days: r.get(14)?,
        notes: r.get(15)?,
        created_at: r.get(16)?,
        updated_at: r.get(17)?,
        archived_at: r.get(18)?,
        balance: r.get(19)?,
    })
}

struct Clean {
    name: String,
    phone: Option<String>,
    email: Option<String>,
    state_code: Option<String>,
    pincode: Option<String>,
    gstin: Option<String>,
    customer_type: String,
}

fn clean(input: &PartyInput) -> CoreResult<Clean> {
    if !["customer", "supplier", "both"].contains(&input.kind.as_str()) {
        return Err(CoreError::field(
            "kind",
            "Kind must be customer, supplier or both",
        ));
    }
    let gstin = v::opt_with(&input.gstin, v::validate_gstin)?;
    let mut state_code = v::opt_with(&input.state_code, v::validate_state)?;
    if let Some(g) = &gstin {
        match &state_code {
            None => state_code = Some(g[..2].to_string()),
            Some(s) if s != &g[..2] => {
                return Err(CoreError::field(
                    "state_code",
                    "State does not match the GSTIN",
                ));
            }
            _ => {}
        }
    }
    if input.credit_limit < 0 || input.credit_days < 0 {
        return Err(CoreError::field(
            "credit_limit",
            "Credit limit and days cannot be negative",
        ));
    }
    let customer_type = input
        .customer_type
        .clone()
        .unwrap_or_else(|| "retail".into());
    if !["retail", "wholesale", "business", "other"].contains(&customer_type.as_str()) {
        return Err(CoreError::field("customer_type", "Unknown customer type"));
    }
    Ok(Clean {
        name: v::require_text("name", &input.name, 120)?,
        phone: v::opt_with(&input.phone, v::validate_phone)?,
        email: v::opt_with(&input.email, v::validate_email)?,
        state_code,
        pincode: v::opt_with(&input.pincode, v::validate_pincode)?,
        gstin,
        customer_type,
    })
}

fn duplicate_check(
    conn: &Connection,
    business_id: &str,
    c: &Clean,
    kind: &str,
    exclude: Option<&str>,
) -> CoreResult<()> {
    if let Some(phone) = &c.phone {
        let dup: Option<String> = conn
            .query_row(
                "SELECT name FROM parties WHERE business_id = ?1 AND phone = ?2 AND archived_at IS NULL
                   AND (kind = ?3 OR kind = 'both' OR ?3 = 'both') AND (?4 IS NULL OR id <> ?4)",
                params![business_id, phone, kind, exclude],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(name) = dup {
            return Err(CoreError::Conflict(format!(
                "{name} already uses mobile number {phone}"
            )));
        }
    }
    Ok(())
}

pub fn create(conn: &Connection, business_id: &str, input: &PartyInput) -> CoreResult<Party> {
    let c = clean(input)?;
    duplicate_check(conn, business_id, &c, &input.kind, None)?;
    let id = new_id();
    let ts = now();
    let tx = crate::database::Tx::begin(conn)?;
    tx.execute(
        "INSERT INTO parties (id, business_id, kind, name, phone, email, address, city, state_code, pincode, gstin,
            customer_type, opening_balance, credit_limit, credit_days, notes, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?17)",
        params![
            id, business_id, input.kind, c.name, c.phone, c.email, v::opt_text("address", &input.address, 400)?,
            v::opt_text("city", &input.city, 80)?, c.state_code, c.pincode, c.gstin, c.customer_type,
            input.opening_balance, input.credit_limit, input.credit_days, v::opt_text("notes", &input.notes, 2000)?, ts,
        ],
    )
    .map_err(|e| match e {
        rusqlite::Error::SqliteFailure(f, _) if f.code == rusqlite::ErrorCode::ConstraintViolation => {
            CoreError::Conflict("A party with this GSTIN already exists".into())
        }
        other => other.into(),
    })?;
    if input.opening_balance != 0 {
        let mut p = Posting::new();
        if input.opening_balance > 0 {
            p.debit(code::RECEIVABLE, Some(&id), input.opening_balance)
                .credit(code::OPENING_EQUITY, None, input.opening_balance);
        } else {
            let amt = -input.opening_balance;
            p.debit(code::OPENING_EQUITY, None, amt)
                .credit(code::PAYABLE, Some(&id), amt);
        }
        p.post(
            &tx,
            business_id,
            &today().to_string(),
            "party_opening",
            Some(&id),
            &format!("Opening balance — {}", c.name),
        )?;
    }
    audit(&tx, Some(business_id), "party", &id, "create", &c.name)?;
    tx.commit()?;
    get(conn, business_id, &id)
}

pub fn update(
    conn: &Connection,
    business_id: &str,
    id: &str,
    input: &PartyInput,
) -> CoreResult<Party> {
    let before = get(conn, business_id, id)?;
    let c = clean(input)?;
    duplicate_check(conn, business_id, &c, &input.kind, Some(id))?;
    if before.kind != input.kind && input.kind != "both" {
        let used: i64 = conn.query_row(
            "SELECT count(*) FROM documents WHERE party_id = ?1 AND doc_type IN
               (CASE WHEN ?2 = 'customer' THEN 'purchase_invoice' ELSE 'sales_invoice' END)",
            params![id, input.kind],
            |r| r.get(0),
        )?;
        if used > 0 {
            return Err(CoreError::field(
                "kind",
                "This party already has documents of the other kind; use 'both'",
            ));
        }
    }
    conn.execute(
        "UPDATE parties SET kind=?3, name=?4, phone=?5, email=?6, address=?7, city=?8, state_code=?9, pincode=?10,
            gstin=?11, customer_type=?12, credit_limit=?13, credit_days=?14, notes=?15, updated_at=?16
          WHERE id=?1 AND business_id=?2",
        params![
            id, business_id, input.kind, c.name, c.phone, c.email, v::opt_text("address", &input.address, 400)?,
            v::opt_text("city", &input.city, 80)?, c.state_code, c.pincode, c.gstin, c.customer_type,
            input.credit_limit, input.credit_days, v::opt_text("notes", &input.notes, 2000)?, now(),
        ],
    )?;
    if input.opening_balance != before.opening_balance {
        // Opening balance changes are posted as a correcting entry, never by rewriting history.
        let diff = input.opening_balance - before.opening_balance;
        let mut p = Posting::new();
        if diff > 0 {
            p.debit(code::RECEIVABLE, Some(id), diff)
                .credit(code::OPENING_EQUITY, None, diff);
        } else {
            p.debit(code::OPENING_EQUITY, None, -diff)
                .credit(code::PAYABLE, Some(id), -diff);
        }
        p.post(
            conn,
            business_id,
            &today().to_string(),
            "party_opening",
            Some(id),
            &format!("Opening balance correction — {}", c.name),
        )?;
        conn.execute(
            "UPDATE parties SET opening_balance = ?2 WHERE id = ?1",
            params![id, input.opening_balance],
        )?;
    }
    audit(conn, Some(business_id), "party", id, "update", &c.name)?;
    get(conn, business_id, id)
}

pub fn get(conn: &Connection, business_id: &str, id: &str) -> CoreResult<Party> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM parties p WHERE p.id = ?1 AND p.business_id = ?2"),
        params![id, business_id],
        from_row,
    )
    .optional()?
    .ok_or_else(|| CoreError::NotFound("Customer or supplier not found".into()))
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub struct PartyQuery {
    pub kind: Option<String>,
    pub search: Option<String>,
    pub include_archived: bool,
    pub only_outstanding: bool,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

pub fn list(conn: &Connection, business_id: &str, q: &PartyQuery) -> CoreResult<Vec<Party>> {
    let search = q
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{}%", s.replace('%', "")));
    let sql = format!(
        "SELECT * FROM (SELECT {COLUMNS} FROM parties p
          WHERE p.business_id = ?1
            AND (?2 IS NULL OR p.kind = ?2 OR p.kind = 'both')
            AND (?3 IS NULL OR p.name LIKE ?3 OR p.phone LIKE ?3 OR p.gstin LIKE ?3)
            AND (?4 = 1 OR p.archived_at IS NULL))
          WHERE (?5 = 0 OR balance <> 0)
          ORDER BY name COLLATE NOCASE LIMIT ?6 OFFSET ?7"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(
        params![
            business_id,
            q.kind,
            search,
            q.include_archived as i64,
            q.only_outstanding as i64,
            q.limit.unwrap_or(50).clamp(1, 500),
            q.offset.unwrap_or(0).max(0)
        ],
        from_row,
    )?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn find_by_phone(
    conn: &Connection,
    business_id: &str,
    phone: &str,
) -> CoreResult<Option<Party>> {
    let phone = v::validate_phone(phone)?;
    Ok(conn
        .query_row(&format!("SELECT {COLUMNS} FROM parties p WHERE p.business_id = ?1 AND p.phone = ?2 AND p.archived_at IS NULL"), params![business_id, phone], from_row)
        .optional()?)
}

pub fn archive(conn: &Connection, business_id: &str, id: &str) -> CoreResult<()> {
    let p = get(conn, business_id, id)?;
    if accounting::party_balance(conn, id)? != 0 {
        return Err(CoreError::Conflict(format!(
            "{} still has an outstanding balance",
            p.name
        )));
    }
    conn.execute(
        "UPDATE parties SET archived_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now()],
    )?;
    audit(conn, Some(business_id), "party", id, "archive", &p.name)?;
    Ok(())
}
