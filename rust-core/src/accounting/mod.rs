//! Double-entry bookkeeping.
//!
//! Every financial event is posted as one balanced journal entry; nothing is ever edited or
//! deleted — a cancellation or edit posts a reversing entry. Receivables and payables are
//! party-tagged lines on the AR and AP control accounts, so a party's balance is simply the
//! sum of their lines.
//!
//! Inventory is perpetual: purchases debit Inventory at cost, sales credit it at the moving
//! average cost and debit Cost of goods sold.

pub mod expenses;

use std::collections::BTreeMap;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::error::{CoreError, CoreResult};
use crate::models::money::Paise;
use crate::models::{new_id, now};

pub mod code {
    pub const CASH: &str = "1000";
    pub const BANK: &str = "1010";
    pub const RECEIVABLE: &str = "1100";
    pub const INVENTORY: &str = "1200";
    pub const INPUT_CGST: &str = "1300";
    pub const INPUT_SGST: &str = "1310";
    pub const INPUT_IGST: &str = "1320";
    pub const INPUT_CESS: &str = "1330";
    pub const PAYABLE: &str = "2000";
    pub const OUTPUT_CGST: &str = "2100";
    pub const OUTPUT_SGST: &str = "2110";
    pub const OUTPUT_IGST: &str = "2120";
    pub const OUTPUT_CESS: &str = "2130";
    pub const OPENING_EQUITY: &str = "3000";
    pub const CAPITAL: &str = "3100";
    pub const SALES: &str = "4000";
    pub const SALES_RETURNS: &str = "4010";
    pub const INVENTORY_GAIN: &str = "4100";
    pub const ROUND_OFF: &str = "4900";
    pub const COGS: &str = "5000";
    pub const DIRECT_EXPENSES: &str = "5200";
    pub const INVENTORY_LOSS: &str = "5300";
}

/// Default expense categories and their accounts.
pub const EXPENSE_CATEGORIES: [(&str, &str, &str); 9] = [
    ("rent", "6000", "Rent"),
    ("salary", "6010", "Salary and wages"),
    ("electricity", "6020", "Electricity"),
    ("transport", "6030", "Transport"),
    ("marketing", "6040", "Marketing"),
    ("internet", "6050", "Internet and telephone"),
    ("maintenance", "6060", "Repairs and maintenance"),
    ("office", "6070", "Office expenses"),
    ("other", "6090", "Other expenses"),
];

const CHART: [(&str, &str, &str); 22] = [
    (code::CASH, "Cash in hand", "asset"),
    (code::BANK, "Bank / UPI / card", "asset"),
    (code::RECEIVABLE, "Accounts receivable", "asset"),
    (code::INVENTORY, "Inventory", "asset"),
    (code::INPUT_CGST, "Input CGST", "asset"),
    (code::INPUT_SGST, "Input SGST/UTGST", "asset"),
    (code::INPUT_IGST, "Input IGST", "asset"),
    (code::INPUT_CESS, "Input cess", "asset"),
    (code::PAYABLE, "Accounts payable", "liability"),
    (code::OUTPUT_CGST, "Output CGST", "liability"),
    (code::OUTPUT_SGST, "Output SGST/UTGST", "liability"),
    (code::OUTPUT_IGST, "Output IGST", "liability"),
    (code::OUTPUT_CESS, "Output cess", "liability"),
    (code::OPENING_EQUITY, "Opening balance equity", "equity"),
    (code::CAPITAL, "Owner's capital", "equity"),
    (code::SALES, "Sales", "income"),
    (code::SALES_RETURNS, "Sales returns", "income"),
    (code::INVENTORY_GAIN, "Stock gain", "income"),
    (code::ROUND_OFF, "Round off", "income"),
    (code::COGS, "Cost of goods sold", "expense"),
    (code::DIRECT_EXPENSES, "Direct expenses", "expense"),
    (
        code::INVENTORY_LOSS,
        "Stock loss (damage, expiry, shortage)",
        "expense",
    ),
];

pub fn seed_chart(conn: &Connection, business_id: &str) -> CoreResult<()> {
    let mut stmt = conn.prepare(
        "INSERT OR IGNORE INTO accounts (business_id, code, name, kind, is_system) VALUES (?1, ?2, ?3, ?4, 1)",
    )?;
    for (c, n, k) in CHART {
        stmt.execute(params![business_id, c, n, k])?;
    }
    for (_, c, n) in EXPENSE_CATEGORIES {
        stmt.execute(params![business_id, c, n, "expense"])?;
    }
    Ok(())
}

pub fn expense_account(category: &str) -> &'static str {
    EXPENSE_CATEGORIES
        .iter()
        .find(|(k, _, _)| *k == category)
        .map(|(_, c, _)| *c)
        .unwrap_or("6090")
}

pub fn money_account(mode: &str) -> &'static str {
    if mode == "cash" {
        code::CASH
    } else {
        code::BANK
    }
}

/// A journal entry being built. Amounts may be given signed: a negative debit becomes a credit.
#[derive(Debug, Default)]
pub struct Posting {
    lines: Vec<(String, Option<String>, Paise)>, // (account, party, signed: + debit / − credit)
}

impl Posting {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn debit(&mut self, account: &str, party: Option<&str>, amount: Paise) -> &mut Self {
        if amount != 0 {
            self.lines
                .push((account.to_string(), party.map(str::to_string), amount));
        }
        self
    }

    pub fn credit(&mut self, account: &str, party: Option<&str>, amount: Paise) -> &mut Self {
        self.debit(account, party, -amount)
    }

    pub fn is_empty(&self) -> bool {
        self.lines.is_empty()
    }

    /// Write the entry. Fails if it does not balance.
    pub fn post(
        &self,
        conn: &Connection,
        business_id: &str,
        date: &str,
        source_type: &str,
        source_id: Option<&str>,
        narration: &str,
    ) -> CoreResult<Option<String>> {
        if self.lines.is_empty() {
            return Ok(None);
        }
        let sum: Paise = self.lines.iter().map(|l| l.2).sum();
        if sum != 0 {
            return Err(CoreError::Integrity(format!(
                "journal entry for {source_type} does not balance (difference {sum} paise)"
            )));
        }
        let entry_id = new_id();
        conn.execute(
            "INSERT INTO journal_entries (id, business_id, entry_date, source_type, source_id, narration, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![entry_id, business_id, date, source_type, source_id, narration, now()],
        )?;
        let mut stmt = conn.prepare(
            "INSERT INTO journal_lines (id, entry_id, business_id, account_code, party_id, debit, credit)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        )?;
        for (acct, party, amt) in &self.lines {
            let (dr, cr) = if *amt > 0 { (*amt, 0) } else { (0, -*amt) };
            stmt.execute(params![
                new_id(),
                entry_id,
                business_id,
                acct,
                party,
                dr,
                cr
            ])?;
        }
        Ok(Some(entry_id))
    }
}

/// Post a reversing entry for every not-yet-reversed entry of a source.
pub fn reverse_source(
    conn: &Connection,
    business_id: &str,
    source_type: &str,
    source_id: &str,
    date: &str,
    narration: &str,
) -> CoreResult<usize> {
    let mut stmt = conn.prepare(
        "SELECT e.id FROM journal_entries e
          WHERE e.business_id = ?1 AND e.source_type = ?2 AND e.source_id = ?3 AND e.reverses_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM journal_entries r WHERE r.reverses_id = e.id)",
    )?;
    let ids: Vec<String> = stmt
        .query_map(params![business_id, source_type, source_id], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    for id in &ids {
        let rev_id = new_id();
        conn.execute(
            "INSERT INTO journal_entries (id, business_id, entry_date, source_type, source_id, narration, reverses_id, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![rev_id, business_id, date, source_type, source_id, narration, id, now()],
        )?;
        let mut sel = conn.prepare(
            "SELECT business_id, account_code, party_id, debit, credit FROM journal_lines WHERE entry_id = ?1",
        )?;
        let lines: Vec<(String, String, Option<String>, Paise, Paise)> = sel
            .query_map([id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })?
            .collect::<Result<_, _>>()?;
        for (biz, acct, party, debit, credit) in lines {
            conn.execute(
                "INSERT INTO journal_lines (id, entry_id, business_id, account_code, party_id, debit, credit)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![new_id(), rev_id, biz, acct, party, credit, debit],
            )?;
        }
    }
    Ok(ids.len())
}

/// Net balance of a party across receivable and payable: positive means the party owes us.
pub fn party_balance(conn: &Connection, party_id: &str) -> CoreResult<Paise> {
    Ok(conn.query_row(
        "SELECT coalesce(sum(debit - credit), 0) FROM journal_lines
          WHERE party_id = ?1 AND account_code IN (?2, ?3)",
        params![party_id, code::RECEIVABLE, code::PAYABLE],
        |r| r.get(0),
    )?)
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AccountBalance {
    pub code: String,
    pub name: String,
    pub kind: String,
    pub debit: Paise,
    pub credit: Paise,
    /// debit − credit
    pub balance: Paise,
}

/// Trial balance up to and including `to` (all dates when None).
pub fn trial_balance(
    conn: &Connection,
    business_id: &str,
    to: Option<&str>,
) -> CoreResult<Vec<AccountBalance>> {
    let mut stmt = conn.prepare(
        "SELECT a.code, a.name, a.kind,
                coalesce(sum(l.debit), 0), coalesce(sum(l.credit), 0)
           FROM accounts a
           LEFT JOIN journal_lines l ON l.business_id = a.business_id AND l.account_code = a.code
                 AND (?2 IS NULL OR l.entry_id IN (SELECT id FROM journal_entries WHERE entry_date <= ?2))
          WHERE a.business_id = ?1
          GROUP BY a.code ORDER BY a.code",
    )?;
    let rows = stmt.query_map(params![business_id, to], |r| {
        let debit: Paise = r.get(3)?;
        let credit: Paise = r.get(4)?;
        Ok(AccountBalance {
            code: r.get(0)?,
            name: r.get(1)?,
            kind: r.get(2)?,
            debit,
            credit,
            balance: debit - credit,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// Balance of one account between two dates (inclusive), debit − credit.
pub fn account_movement(
    conn: &Connection,
    business_id: &str,
    account: &str,
    from: &str,
    to: &str,
) -> CoreResult<Paise> {
    Ok(conn.query_row(
        "SELECT coalesce(sum(l.debit - l.credit), 0) FROM journal_lines l
           JOIN journal_entries e ON e.id = l.entry_id
          WHERE l.business_id = ?1 AND l.account_code = ?2 AND e.entry_date BETWEEN ?3 AND ?4",
        params![business_id, account, from, to],
        |r| r.get(0),
    )?)
}

#[derive(Debug, Serialize)]
pub struct LedgerRow {
    pub date: String,
    pub source_type: String,
    pub source_id: Option<String>,
    pub narration: Option<String>,
    pub debit: Paise,
    pub credit: Paise,
    pub balance: Paise,
}

#[derive(Debug, Serialize)]
pub struct Ledger {
    pub opening: Paise,
    pub rows: Vec<LedgerRow>,
    pub closing: Paise,
}

/// Ledger of a party (AR + AP) or of an account, with running balance (debit − credit).
pub fn ledger(
    conn: &Connection,
    business_id: &str,
    party_id: Option<&str>,
    account: Option<&str>,
    from: &str,
    to: &str,
) -> CoreResult<Ledger> {
    if party_id.is_none() && account.is_none() {
        return Err(CoreError::validation("A party or an account is required"));
    }
    let filter = "l.business_id = ?1
        AND (?2 IS NULL OR (l.party_id = ?2 AND l.account_code IN ('1100', '2000')))
        AND (?3 IS NULL OR l.account_code = ?3)";
    let opening: Paise = conn.query_row(
        &format!(
            "SELECT coalesce(sum(l.debit - l.credit), 0) FROM journal_lines l
               JOIN journal_entries e ON e.id = l.entry_id WHERE {filter} AND e.entry_date < ?4"
        ),
        params![business_id, party_id, account, from],
        |r| r.get(0),
    )?;
    let mut stmt = conn.prepare(&format!(
        "SELECT e.entry_date, e.source_type, e.source_id, e.narration, sum(l.debit), sum(l.credit)
           FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
          WHERE {filter} AND e.entry_date BETWEEN ?4 AND ?5
          GROUP BY e.id ORDER BY e.entry_date, e.created_at"
    ))?;
    let mut balance = opening;
    let mut rows = Vec::new();
    let mapped = stmt.query_map(params![business_id, party_id, account, from, to], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, Option<String>>(2)?,
            r.get::<_, Option<String>>(3)?,
            r.get::<_, Paise>(4)?,
            r.get::<_, Paise>(5)?,
        ))
    })?;
    for m in mapped {
        let (date, source_type, source_id, narration, debit, credit) = m?;
        balance += debit - credit;
        rows.push(LedgerRow {
            date,
            source_type,
            source_id,
            narration,
            debit,
            credit,
            balance,
        });
    }
    Ok(Ledger {
        opening,
        rows,
        closing: balance,
    })
}

#[derive(Debug, Deserialize)]
pub struct JournalLineInput {
    pub account_code: String,
    pub party_id: Option<String>,
    #[serde(default)]
    pub debit: Paise,
    #[serde(default)]
    pub credit: Paise,
}

/// A manual journal entry (e.g. capital introduced, drawings, corrections).
pub fn manual_journal(
    conn: &Connection,
    business_id: &str,
    date: &str,
    narration: &str,
    lines: &[JournalLineInput],
) -> CoreResult<String> {
    if lines.len() < 2 {
        return Err(CoreError::validation(
            "A journal entry needs at least two lines",
        ));
    }
    let mut p = Posting::new();
    for l in lines {
        if (l.debit > 0) == (l.credit > 0) || l.debit < 0 || l.credit < 0 {
            return Err(CoreError::validation(
                "Each line needs either a debit or a credit amount",
            ));
        }
        let exists: Option<String> = conn
            .query_row(
                "SELECT code FROM accounts WHERE business_id = ?1 AND code = ?2",
                params![business_id, l.account_code],
                |r| r.get(0),
            )
            .optional()?;
        if exists.is_none() {
            return Err(CoreError::field(
                "account_code",
                format!("Account {} does not exist", l.account_code),
            ));
        }
        if l.debit > 0 {
            p.debit(&l.account_code, l.party_id.as_deref(), l.debit);
        } else {
            p.credit(&l.account_code, l.party_id.as_deref(), l.credit);
        }
    }
    let total: Paise = lines.iter().map(|l| l.debit - l.credit).sum();
    if total != 0 {
        return Err(CoreError::validation("Debits and credits must be equal"));
    }
    let id = p
        .post(conn, business_id, date, "journal", None, narration)?
        .expect("non-empty");
    conn.execute(
        "UPDATE journal_entries SET source_id = ?1 WHERE id = ?1",
        params![id],
    )?;
    Ok(id)
}

/// Sum of balances per account kind: used for the summary P&L and to check the books balance.
pub fn totals_by_kind(rows: &[AccountBalance]) -> BTreeMap<String, Paise> {
    let mut m = BTreeMap::new();
    for r in rows {
        *m.entry(r.kind.clone()).or_insert(0) += r.balance;
    }
    m
}
