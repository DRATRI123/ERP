//! Expenses: each one is posted Dr expense account / Cr cash or bank. Voiding reverses it.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use super::{expense_account, money_account, reverse_source, Posting, EXPENSE_CATEGORIES};
use crate::error::{CoreError, CoreResult};
use crate::models::money::Paise;
use crate::models::{audit, b2i, new_id, now};
use crate::validation as v;

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub struct ExpenseInput {
    pub date: String,
    pub category: String,
    pub amount: Paise,
    pub mode: String,
    pub notes: Option<String>,
    pub receipt_path: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Expense {
    pub id: String,
    pub date: String,
    pub category: String,
    pub amount: Paise,
    pub mode: String,
    pub notes: Option<String>,
    pub receipt_path: Option<String>,
    pub status: String,
    pub created_at: String,
}

pub fn create(conn: &Connection, business_id: &str, input: &ExpenseInput) -> CoreResult<Expense> {
    let date = v::parse_date("date", &input.date)?.to_string();
    if !EXPENSE_CATEGORIES
        .iter()
        .any(|(k, _, _)| *k == input.category)
    {
        return Err(CoreError::field("category", "Unknown expense category"));
    }
    if input.amount <= 0 {
        return Err(CoreError::field("amount", "Amount must be more than zero"));
    }
    if !crate::billing::payments::MODES.contains(&input.mode.as_str()) {
        return Err(CoreError::field("mode", "Unknown payment mode"));
    }
    let tx = crate::database::Tx::begin(conn)?;
    let id = new_id();
    let notes = v::opt_text("notes", &input.notes, 500)?;
    tx.execute(
        "INSERT INTO expenses (id, business_id, expense_date, category, amount, mode, notes, receipt_path, created_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
        params![id, business_id, date, input.category, input.amount, input.mode, notes, input.receipt_path, now()],
    )?;
    let mut p = Posting::new();
    p.debit(expense_account(&input.category), None, input.amount)
        .credit(money_account(&input.mode), None, input.amount);
    p.post(
        &tx,
        business_id,
        &date,
        "expense",
        Some(&id),
        &format!("Expense — {} {}", input.category, notes.unwrap_or_default()),
    )?;
    audit(
        &tx,
        Some(business_id),
        "expense",
        &id,
        "create",
        &input.amount.to_string(),
    )?;
    tx.commit()?;
    get(conn, business_id, &id)
}

pub fn void(
    conn: &Connection,
    business_id: &str,
    id: &str,
    reason: &str,
    date: &str,
) -> CoreResult<Expense> {
    let e = get(conn, business_id, id)?;
    if e.status != "active" {
        return Err(CoreError::Conflict("This expense is already void".into()));
    }
    let reason = v::require_text("reason", reason, 500)?;
    let date = v::parse_date("date", date)?.to_string();
    let tx = crate::database::Tx::begin(conn)?;
    tx.execute("UPDATE expenses SET status = 'void' WHERE id = ?1", [id])?;
    reverse_source(
        &tx,
        business_id,
        "expense",
        id,
        &date,
        &format!("Void expense: {reason}"),
    )?;
    audit(&tx, Some(business_id), "expense", id, "void", &reason)?;
    tx.commit()?;
    get(conn, business_id, id)
}

fn from_row(r: &rusqlite::Row) -> rusqlite::Result<Expense> {
    Ok(Expense {
        id: r.get(0)?,
        date: r.get(1)?,
        category: r.get(2)?,
        amount: r.get(3)?,
        mode: r.get(4)?,
        notes: r.get(5)?,
        receipt_path: r.get(6)?,
        status: r.get(7)?,
        created_at: r.get(8)?,
    })
}

const COLS: &str =
    "id, expense_date, category, amount, mode, notes, receipt_path, status, created_at";

pub fn get(conn: &Connection, business_id: &str, id: &str) -> CoreResult<Expense> {
    conn.query_row(
        &format!("SELECT {COLS} FROM expenses WHERE id = ?1 AND business_id = ?2"),
        params![id, business_id],
        from_row,
    )
    .optional()?
    .ok_or_else(|| CoreError::NotFound("Expense not found".into()))
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub struct ExpenseQuery {
    pub from: Option<String>,
    pub to: Option<String>,
    pub category: Option<String>,
    pub include_void: bool,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

pub fn list(conn: &Connection, business_id: &str, q: &ExpenseQuery) -> CoreResult<Vec<Expense>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM expenses WHERE business_id = ?1 AND (?2 IS NULL OR expense_date >= ?2)
            AND (?3 IS NULL OR expense_date <= ?3) AND (?4 IS NULL OR category = ?4) AND (?5 = 1 OR status = 'active')
          ORDER BY expense_date DESC, created_at DESC LIMIT ?6 OFFSET ?7"
    ))?;
    let rows = stmt.query_map(
        params![
            business_id,
            q.from,
            q.to,
            q.category,
            b2i(q.include_void),
            q.limit.unwrap_or(50).clamp(1, 500),
            q.offset.unwrap_or(0).max(0)
        ],
        from_row,
    )?;
    Ok(rows.collect::<Result<_, _>>()?)
}
