//! Bulk import of products and parties. The app parses CSV/Excel and maps columns; the engine
//! validates every row, flags duplicates, returns a preview, and commits all valid rows in one
//! transaction.

use std::collections::HashSet;

use rusqlite::Connection;
use serde::Serialize;

use crate::error::{CoreError, CoreResult};
use crate::masters::{parties, products};
use crate::validation as v;

#[derive(Debug, Serialize)]
pub struct RowResult {
    pub row: usize,
    pub ok: bool,
    pub duplicate: bool,
    pub errors: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct ImportPreview {
    pub total: usize,
    pub valid: usize,
    pub duplicates: usize,
    pub invalid: usize,
    pub rows: Vec<RowResult>,
}

fn existing_set(conn: &Connection, sql: &str, biz: &str) -> CoreResult<HashSet<String>> {
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map([biz], |r| r.get::<_, Option<String>>(0))?;
    let mut set = HashSet::new();
    for r in rows {
        if let Some(v) = r? {
            set.insert(v);
        }
    }
    Ok(set)
}

pub fn preview_products(
    conn: &Connection,
    biz: &str,
    rows: &[products::ProductInput],
) -> CoreResult<ImportPreview> {
    let rates = crate::masters::business::active_rates(conn, biz)?;
    // One read of existing names and codes instead of a query per row.
    let mut seen_names = existing_set(
        conn,
        "SELECT lower(name) FROM products WHERE business_id = ?1 AND archived_at IS NULL",
        biz,
    )?;
    let mut seen_codes = existing_set(conn, "SELECT sku FROM products WHERE business_id = ?1 UNION SELECT barcode FROM products WHERE business_id = ?1", biz)?;
    let mut out = Vec::with_capacity(rows.len());
    for (i, r) in rows.iter().enumerate() {
        let mut errors = Vec::new();
        let mut duplicate = false;
        if r.name.trim().is_empty() {
            errors.push("Name is missing".to_string());
        }
        if crate::taxation::validate_rate(r.gst_rate_bp, &rates).is_err() {
            errors.push(format!(
                "GST rate {}% is not valid",
                r.gst_rate_bp as f64 / 100.0
            ));
        }
        if let Some(h) = r.hsn_sac.as_deref().filter(|s| !s.trim().is_empty()) {
            if v::validate_hsn(h).is_err() {
                errors.push(format!("HSN/SAC {h} is not valid"));
            }
        }
        if r.selling_price < 0 || r.purchase_price < 0 || r.mrp < 0 {
            errors.push("Prices cannot be negative".into());
        }
        if !r.name.trim().is_empty() && !seen_names.insert(r.name.trim().to_lowercase()) {
            duplicate = true;
        }
        for code in [r.sku.as_deref(), r.barcode.as_deref()]
            .into_iter()
            .flatten()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if !seen_codes.insert(code.to_string()) {
                duplicate = true;
            }
        }
        out.push(RowResult {
            row: i + 1,
            ok: errors.is_empty() && !duplicate,
            duplicate,
            errors,
        });
    }
    Ok(summarise(out))
}

pub fn preview_parties(
    conn: &Connection,
    biz: &str,
    rows: &[parties::PartyInput],
) -> CoreResult<ImportPreview> {
    let mut seen = existing_set(conn, "SELECT gstin FROM parties WHERE business_id = ?1 UNION SELECT phone FROM parties WHERE business_id = ?1 AND archived_at IS NULL", biz)?;
    let mut out = Vec::with_capacity(rows.len());
    for (i, r) in rows.iter().enumerate() {
        let mut errors = Vec::new();
        let mut duplicate = false;
        if r.name.trim().is_empty() {
            errors.push("Name is missing".to_string());
        }
        if !["customer", "supplier", "both"].contains(&r.kind.as_str()) {
            errors.push("Type must be customer, supplier or both".into());
        }
        if let Some(g) = r.gstin.as_deref().filter(|s| !s.trim().is_empty()) {
            match v::validate_gstin(g) {
                Ok(g) => {
                    if !seen.insert(g.clone()) {
                        duplicate = true;
                    }
                }
                Err(e) => errors.push(e.to_string()),
            }
        }
        if let Some(p) = r.phone.as_deref().filter(|s| !s.trim().is_empty()) {
            match v::validate_phone(p) {
                Ok(p) => {
                    if !seen.insert(p.clone()) {
                        duplicate = true;
                    }
                }
                Err(_) => errors.push(format!("Phone {p} is not a valid mobile number")),
            }
        }
        if let Some(e) = r.email.as_deref().filter(|s| !s.trim().is_empty()) {
            if v::validate_email(e).is_err() {
                errors.push(format!("E-mail {e} is not valid"));
            }
        }
        out.push(RowResult {
            row: i + 1,
            ok: errors.is_empty() && !duplicate,
            duplicate,
            errors,
        });
    }
    Ok(summarise(out))
}

fn summarise(rows: Vec<RowResult>) -> ImportPreview {
    ImportPreview {
        total: rows.len(),
        valid: rows.iter().filter(|r| r.ok).count(),
        duplicates: rows.iter().filter(|r| r.duplicate).count(),
        invalid: rows.iter().filter(|r| !r.errors.is_empty()).count(),
        rows,
    }
}

/// Commit the rows the preview marked valid, in one transaction. Returns how many were added.
pub fn commit_products(
    conn: &Connection,
    biz: &str,
    rows: &[products::ProductInput],
) -> CoreResult<usize> {
    let preview = preview_products(conn, biz, rows)?;
    let tx = crate::database::Tx::begin(conn)?;
    let mut added = 0;
    for (r, res) in rows.iter().zip(&preview.rows) {
        if res.ok {
            products::create(&tx, biz, r)
                .map_err(|e| CoreError::validation(format!("Row {}: {}", res.row, e)))?;
            added += 1;
        }
    }
    tx.commit()?;
    Ok(added)
}

pub fn commit_parties(
    conn: &Connection,
    biz: &str,
    rows: &[parties::PartyInput],
) -> CoreResult<usize> {
    let preview = preview_parties(conn, biz, rows)?;
    let tx = crate::database::Tx::begin(conn)?;
    let mut added = 0;
    for (r, res) in rows.iter().zip(&preview.rows) {
        if res.ok {
            parties::create(&tx, biz, r)
                .map_err(|e| CoreError::validation(format!("Row {}: {}", res.row, e)))?;
            added += 1;
        }
    }
    tx.commit()?;
    Ok(added)
}
