//! The stock ledger. A product's stock is the sum of its movements; `products.stock_milli` is a
//! cache that is only ever changed in the same transaction as a movement row, and the
//! integrity check compares the two. Costing is moving weighted average.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::accounting::{code, Posting};
use crate::error::{CoreError, CoreResult};
use crate::models::money::{amount_for, weighted_average, Milli, Paise};
use crate::models::{audit, new_id, now};

pub const KINDS: [&str; 9] = [
    "opening",
    "purchase",
    "sale",
    "sales_return",
    "purchase_return",
    "adjustment",
    "damaged",
    "expired",
    "reversal",
];

#[derive(Debug, Clone, Default)]
pub struct BatchRef {
    pub batch_no: String,
    pub expiry_date: Option<String>,
    pub mrp: Paise,
}

pub struct MovementInput<'a> {
    pub business_id: &'a str,
    pub product_id: &'a str,
    pub kind: &'a str,
    pub qty: Milli,
    pub unit_cost: Paise,
    pub date: &'a str,
    pub ref_type: Option<&'a str>,
    pub ref_id: Option<&'a str>,
    pub batch: Option<BatchRef>,
    pub note: Option<&'a str>,
    pub allow_negative: bool,
}

struct ProductStock {
    name: String,
    stock: Milli,
    avg_cost: Paise,
    track: bool,
}

fn product_stock(
    conn: &Connection,
    business_id: &str,
    product_id: &str,
) -> CoreResult<ProductStock> {
    conn.query_row(
        "SELECT name, stock_milli, avg_cost, track_stock FROM products WHERE id = ?1 AND business_id = ?2",
        params![product_id, business_id],
        |r| Ok(ProductStock { name: r.get(0)?, stock: r.get(1)?, avg_cost: r.get(2)?, track: r.get(3)? }),
    )
    .optional()?
    .ok_or_else(|| CoreError::NotFound("Product not found".into()))
}

/// Record one movement and update the cached balance. Returns `None` for products that do
/// not track stock (services).
pub fn apply(conn: &Connection, m: MovementInput) -> CoreResult<Option<String>> {
    if !KINDS.contains(&m.kind) {
        return Err(CoreError::validation(format!(
            "Unknown stock movement kind {}",
            m.kind
        )));
    }
    if m.qty == 0 {
        return Ok(None);
    }
    let p = product_stock(conn, m.business_id, m.product_id)?;
    if !p.track {
        return Ok(None);
    }
    let new_stock = p.stock + m.qty;
    if m.qty < 0 && new_stock < 0 && !m.allow_negative {
        return Err(CoreError::Validation {
            message: format!(
                "Not enough stock of {}: {} available",
                p.name,
                fmt_qty(p.stock)
            ),
            field: Some("qty".into()),
        });
    }
    let new_avg = if m.qty > 0 && m.unit_cost > 0 {
        weighted_average(p.stock, p.avg_cost, m.qty, m.unit_cost)
    } else {
        p.avg_cost
    };
    let batch_id = match &m.batch {
        Some(b) if !b.batch_no.trim().is_empty() => {
            Some(upsert_batch(conn, m.product_id, b, m.qty)?)
        }
        _ => None,
    };
    let id = new_id();
    conn.execute(
        "INSERT INTO stock_movements (id, business_id, product_id, batch_id, movement_date, kind, qty_milli, unit_cost,
            ref_type, ref_id, note, created_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)",
        params![id, m.business_id, m.product_id, batch_id, m.date, m.kind, m.qty, m.unit_cost, m.ref_type, m.ref_id, m.note, now()],
    )?;
    conn.execute(
        "UPDATE products SET stock_milli = ?2, avg_cost = ?3, updated_at = ?4 WHERE id = ?1",
        params![m.product_id, new_stock, new_avg, now()],
    )?;
    Ok(Some(id))
}

fn upsert_batch(
    conn: &Connection,
    product_id: &str,
    b: &BatchRef,
    qty: Milli,
) -> CoreResult<String> {
    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM batches WHERE product_id = ?1 AND batch_no = ?2",
            params![product_id, b.batch_no.trim()],
            |r| r.get(0),
        )
        .optional()?;
    match existing {
        Some(id) => {
            conn.execute(
                "UPDATE batches SET stock_milli = stock_milli + ?2 WHERE id = ?1",
                params![id, qty],
            )?;
            Ok(id)
        }
        None => {
            let id = new_id();
            conn.execute(
                "INSERT INTO batches (id, product_id, batch_no, expiry_date, mrp, stock_milli, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)",
                params![id, product_id, b.batch_no.trim(), b.expiry_date, b.mrp, qty, now()],
            )?;
            Ok(id)
        }
    }
}

/// Reverse every not-yet-reversed movement of a source document. Reversals are always allowed
/// to take stock negative (the original transaction already happened).
pub fn reverse_ref(
    conn: &Connection,
    ref_type: &str,
    ref_id: &str,
    date: &str,
    note: &str,
) -> CoreResult<usize> {
    let mut stmt = conn.prepare(
        "SELECT m.id, m.business_id, m.product_id, m.batch_id, m.qty_milli, m.unit_cost FROM stock_movements m
          WHERE m.ref_type = ?1 AND m.ref_id = ?2 AND m.reverses_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM stock_movements r WHERE r.reverses_id = m.id)",
    )?;
    let rows: Vec<(String, String, String, Option<String>, Milli, Paise)> = stmt
        .query_map(params![ref_type, ref_id], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
            ))
        })?
        .collect::<Result<_, _>>()?;
    for (mid, biz, product_id, batch_id, qty, cost) in &rows {
        let p = product_stock(conn, biz, product_id)?;
        let rev = -qty;
        let new_avg = if rev > 0 && *cost > 0 {
            weighted_average(p.stock, p.avg_cost, rev, *cost)
        } else {
            p.avg_cost
        };
        conn.execute(
            "INSERT INTO stock_movements (id, business_id, product_id, batch_id, movement_date, kind, qty_milli, unit_cost,
                ref_type, ref_id, reverses_id, note, created_at)
             VALUES (?1,?2,?3,?4,?5,'reversal',?6,?7,?8,?9,?10,?11,?12)",
            params![new_id(), biz, product_id, batch_id, date, rev, cost, ref_type, ref_id, mid, note, now()],
        )?;
        conn.execute(
            "UPDATE products SET stock_milli = stock_milli + ?2, avg_cost = ?3, updated_at = ?4 WHERE id = ?1",
            params![product_id, rev, new_avg, now()],
        )?;
        if let Some(b) = batch_id {
            conn.execute(
                "UPDATE batches SET stock_milli = stock_milli + ?2 WHERE id = ?1",
                params![b, rev],
            )?;
        }
    }
    Ok(rows.len())
}

pub fn fmt_qty(q: Milli) -> String {
    let sign = if q < 0 { "-" } else { "" };
    let a = q.unsigned_abs();
    if a.is_multiple_of(1000) {
        format!("{sign}{}", a / 1000)
    } else {
        let s = format!("{sign}{}.{:03}", a / 1000, a % 1000);
        s.trim_end_matches('0').to_string()
    }
}

#[derive(Debug, Deserialize)]
pub struct AdjustInput {
    pub product_id: String,
    /// adjustment (+/−), damaged (−), expired (−)
    pub kind: String,
    /// Signed for 'adjustment'; a positive number for damaged/expired (it is taken out).
    pub qty: Milli,
    pub date: String,
    pub batch_no: Option<String>,
    pub note: Option<String>,
}

/// Manual stock change, posted to the books at average cost.
pub fn adjust(conn: &Connection, business_id: &str, input: &AdjustInput) -> CoreResult<String> {
    crate::validation::parse_date("date", &input.date)?;
    let qty = match input.kind.as_str() {
        "adjustment" => input.qty,
        "damaged" | "expired" => -input.qty.abs(),
        _ => {
            return Err(CoreError::field(
                "kind",
                "Kind must be adjustment, damaged or expired",
            ))
        }
    };
    if qty == 0 {
        return Err(CoreError::field("qty", "Quantity cannot be zero"));
    }
    let note = input
        .note
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if note.is_none() {
        return Err(CoreError::field(
            "note",
            "Give a reason for the stock change",
        ));
    }
    let p = product_stock(conn, business_id, &input.product_id)?;
    if !p.track {
        return Err(CoreError::validation("This item does not track stock"));
    }
    let tx = crate::database::Tx::begin(conn)?;
    let ref_id = new_id();
    apply(
        &tx,
        MovementInput {
            business_id,
            product_id: &input.product_id,
            kind: &input.kind,
            qty,
            unit_cost: p.avg_cost,
            date: &input.date,
            ref_type: Some("stock_adjustment"),
            ref_id: Some(&ref_id),
            batch: input.batch_no.clone().map(|b| BatchRef {
                batch_no: b,
                ..Default::default()
            }),
            note,
            allow_negative: false,
        },
    )?;
    let value = amount_for(p.avg_cost, qty.abs());
    let mut post = Posting::new();
    if qty > 0 {
        post.debit(code::INVENTORY, None, value)
            .credit(code::INVENTORY_GAIN, None, value);
    } else {
        post.debit(code::INVENTORY_LOSS, None, value)
            .credit(code::INVENTORY, None, value);
    }
    post.post(
        &tx,
        business_id,
        &input.date,
        "stock_adjustment",
        Some(&ref_id),
        &format!("{} — {}: {}", input.kind, p.name, note.unwrap_or("")),
    )?;
    audit(
        &tx,
        Some(business_id),
        "stock",
        &input.product_id,
        &input.kind,
        &format!("{} {}", fmt_qty(qty), note.unwrap_or("")),
    )?;
    tx.commit()?;
    Ok(ref_id)
}

#[derive(Debug, Serialize)]
pub struct Movement {
    pub id: String,
    pub date: String,
    pub kind: String,
    pub qty: Milli,
    pub unit_cost: Paise,
    pub ref_type: Option<String>,
    pub ref_id: Option<String>,
    pub ref_number: Option<String>,
    pub batch_no: Option<String>,
    pub note: Option<String>,
    pub balance: Milli,
}

/// Movement history of a product, newest first, with the running balance after each row.
pub fn movements(
    conn: &Connection,
    business_id: &str,
    product_id: &str,
    limit: i64,
) -> CoreResult<Vec<Movement>> {
    let mut stmt = conn.prepare(
        "SELECT m.id, m.movement_date, m.kind, m.qty_milli, m.unit_cost, m.ref_type, m.ref_id, d.number, b.batch_no, m.note,
                sum(m.qty_milli) OVER (ORDER BY m.movement_date, m.created_at, m.id
                                      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
           FROM stock_movements m
           LEFT JOIN documents d ON d.id = m.ref_id
           LEFT JOIN batches b ON b.id = m.batch_id
          WHERE m.business_id = ?1 AND m.product_id = ?2
          ORDER BY m.movement_date DESC, m.created_at DESC, m.id DESC LIMIT ?3",
    )?;
    let rows = stmt.query_map(
        params![business_id, product_id, limit.clamp(1, 1000)],
        |r| {
            Ok(Movement {
                id: r.get(0)?,
                date: r.get(1)?,
                kind: r.get(2)?,
                qty: r.get(3)?,
                unit_cost: r.get(4)?,
                ref_type: r.get(5)?,
                ref_id: r.get(6)?,
                ref_number: r.get(7)?,
                batch_no: r.get(8)?,
                note: r.get(9)?,
                balance: r.get(10)?,
            })
        },
    )?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[derive(Debug, Serialize)]
pub struct BatchInfo {
    pub id: String,
    pub batch_no: String,
    pub expiry_date: Option<String>,
    pub mrp: Paise,
    pub stock: Milli,
}

pub fn batches(conn: &Connection, product_id: &str) -> CoreResult<Vec<BatchInfo>> {
    let mut stmt = conn.prepare(
        "SELECT id, batch_no, expiry_date, mrp, stock_milli FROM batches WHERE product_id = ?1
          ORDER BY coalesce(expiry_date, '9999-12-31'), batch_no",
    )?;
    let rows = stmt.query_map([product_id], |r| {
        Ok(BatchInfo {
            id: r.get(0)?,
            batch_no: r.get(1)?,
            expiry_date: r.get(2)?,
            mrp: r.get(3)?,
            stock: r.get(4)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quantities_format() {
        assert_eq!(fmt_qty(2000), "2");
        assert_eq!(fmt_qty(1250), "1.25");
        assert_eq!(fmt_qty(-500), "-0.5");
        assert_eq!(fmt_qty(-3000), "-3");
    }
}
