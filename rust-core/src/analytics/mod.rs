//! Dashboard and reports. Aggregation runs in SQLite (indexed by business and date) and is
//! returned as JSON rows the app can show, export to CSV or print.
//!
//! Wording matters: **revenue** is what was billed, **collections** is money received, and
//! **profit estimate** is revenue − cost of goods (moving average) − expenses. The profit
//! figure is an estimate for running the shop, not a statutory profit and loss account.

use chrono::Datelike;
use rusqlite::types::ValueRef;
use rusqlite::{params_from_iter, Connection, ToSql};
use serde::Deserialize;
use serde_json::{json, Map, Value};

use crate::accounting::{self, code};
use crate::error::{CoreError, CoreResult};
use crate::models::money::Paise;
use crate::models::today;
use crate::validation as v;

/// Run a query and return each row as a JSON object keyed by column name.
pub fn rows_json(conn: &Connection, sql: &str, args: &[&dyn ToSql]) -> CoreResult<Vec<Value>> {
    let mut stmt = conn.prepare(sql)?;
    let names: Vec<String> = stmt.column_names().map(|s| s.to_string()).collect();
    let mut rows = stmt.query(params_from_iter(args.iter()))?;
    let mut out = Vec::new();
    while let Some(row) = rows.next()? {
        let mut obj = Map::new();
        for (i, name) in names.iter().enumerate() {
            let v = match row.get_ref(i)? {
                ValueRef::Null => Value::Null,
                ValueRef::Integer(n) => json!(n),
                ValueRef::Real(f) => json!(f),
                ValueRef::Text(t) => json!(String::from_utf8_lossy(t)),
                ValueRef::Blob(_) => Value::Null,
            };
            obj.insert(name.clone(), v);
        }
        out.push(Value::Object(obj));
    }
    Ok(out)
}

fn scalar(conn: &Connection, sql: &str, args: &[&dyn ToSql]) -> CoreResult<Paise> {
    Ok(conn
        .query_row(sql, params_from_iter(args.iter()), |r| {
            r.get::<_, Option<i64>>(0)
        })?
        .unwrap_or(0))
}

#[derive(Debug, Deserialize, Default, Clone)]
#[serde(default)]
pub struct Period {
    pub from: Option<String>,
    pub to: Option<String>,
    /// day | week | month | year
    pub group: Option<String>,
    pub limit: Option<i64>,
    pub days: Option<i64>,
}

impl Period {
    fn bounds(&self) -> CoreResult<(String, String)> {
        let to = match &self.to {
            Some(t) => v::parse_date("to", t)?,
            None => today(),
        };
        let from = match &self.from {
            Some(f) => v::parse_date("from", f)?,
            None => to - chrono::Duration::days(29),
        };
        if from > to {
            return Err(CoreError::field(
                "from",
                "The start date is after the end date",
            ));
        }
        Ok((from.to_string(), to.to_string()))
    }

    fn bucket(&self, column: &str) -> CoreResult<String> {
        let f = match self.group.as_deref().unwrap_or("day") {
            "day" => "%Y-%m-%d",
            "week" => "%Y-W%W",
            "month" => "%Y-%m",
            "year" => "%Y",
            _ => {
                return Err(CoreError::field(
                    "group",
                    "Group by day, week, month or year",
                ))
            }
        };
        Ok(format!("strftime('{f}', {column})"))
    }
}

/// Net sales: invoices minus credit notes (sign applied per row).
const SALES_SIGN: &str = "CASE d.doc_type WHEN 'credit_note' THEN -1 ELSE 1 END";
const PURCHASE_SIGN: &str = "CASE d.doc_type WHEN 'debit_note' THEN -1 ELSE 1 END";

pub fn dashboard(conn: &Connection, biz: &str, p: &Period) -> CoreResult<Value> {
    let (from, to) = p.bounds()?;
    let sales = rows_json(
        conn,
        &format!(
            "SELECT coalesce(sum({SALES_SIGN} * d.grand_total), 0) AS revenue,
                    coalesce(sum({SALES_SIGN} * d.taxable_total), 0) AS revenue_excl_tax,
                    coalesce(sum({SALES_SIGN} * d.cost_total), 0) AS cost_of_goods,
                    coalesce(sum(CASE WHEN d.doc_type = 'sales_invoice' THEN 1 ELSE 0 END), 0) AS invoices
               FROM documents d WHERE d.business_id = ?1 AND d.status = 'final'
                AND d.doc_type IN ('sales_invoice', 'credit_note') AND d.doc_date BETWEEN ?2 AND ?3"
        ),
        &[&biz, &from, &to],
    )?
    .remove(0);
    let purchases = scalar(
        conn,
        &format!("SELECT sum({PURCHASE_SIGN} * d.grand_total) FROM documents d WHERE d.business_id = ?1 AND d.status = 'final'
                   AND d.doc_type IN ('purchase_invoice', 'debit_note') AND d.doc_date BETWEEN ?2 AND ?3"),
        &[&biz, &from, &to],
    )?;
    let expenses = scalar(conn, "SELECT sum(amount) FROM expenses WHERE business_id = ?1 AND status = 'active' AND expense_date BETWEEN ?2 AND ?3", &[&biz, &from, &to])?;
    let collections = scalar(
        conn,
        "SELECT sum(amount) FROM payments WHERE business_id = ?1 AND status = 'active' AND direction = 'in' AND is_refund = 0 AND payment_date BETWEEN ?2 AND ?3",
        &[&biz, &from, &to],
    )?;
    let paid_out = scalar(
        conn,
        "SELECT sum(amount) FROM payments WHERE business_id = ?1 AND status = 'active' AND direction = 'out' AND is_refund = 0 AND payment_date BETWEEN ?2 AND ?3",
        &[&biz, &from, &to],
    )?;
    let balances = rows_json(
        conn,
        "SELECT coalesce(sum(CASE WHEN bal > 0 THEN bal ELSE 0 END), 0) AS receivables,
                coalesce(sum(CASE WHEN bal < 0 THEN -bal ELSE 0 END), 0) AS payables
           FROM (SELECT party_id, sum(debit - credit) AS bal FROM journal_lines
                  WHERE business_id = ?1 AND account_code IN ('1100', '2000') GROUP BY party_id)",
        &[&biz],
    )?
    .remove(0);
    let today_s = today().to_string();
    let overdue = scalar(
        conn,
        "SELECT sum(balance_due) FROM documents WHERE business_id = ?1 AND status = 'final' AND doc_type = 'sales_invoice'
            AND balance_due > 0 AND due_date IS NOT NULL AND due_date < ?2",
        &[&biz, &today_s],
    )?;
    let counts = rows_json(
        conn,
        "SELECT (SELECT count(*) FROM parties WHERE business_id = ?1 AND kind IN ('customer', 'both') AND archived_at IS NULL) AS customers,
                (SELECT count(*) FROM parties WHERE business_id = ?1 AND kind IN ('supplier', 'both') AND archived_at IS NULL) AS suppliers,
                (SELECT count(*) FROM products WHERE business_id = ?1 AND archived_at IS NULL) AS products,
                (SELECT count(*) FROM products WHERE business_id = ?1 AND archived_at IS NULL AND track_stock = 1
                    AND min_stock_milli > 0 AND stock_milli <= min_stock_milli) AS low_stock",
        &[&biz],
    )?
    .remove(0);
    let revenue_ex = sales["revenue_excl_tax"].as_i64().unwrap_or(0);
    let cogs = sales["cost_of_goods"].as_i64().unwrap_or(0);
    let recent_invoices = rows_json(
        conn,
        "SELECT id, number, doc_date, party_name, grand_total, balance_due, status FROM documents
          WHERE business_id = ?1 AND doc_type = 'sales_invoice' ORDER BY doc_date DESC, created_at DESC LIMIT 5",
        &[&biz],
    )?;
    let recent_payments = rows_json(
        conn,
        "SELECT p.id, p.payment_date, p.direction, p.amount, p.mode, coalesce(pa.name, 'Walk-in') AS party_name
           FROM payments p LEFT JOIN parties pa ON pa.id = p.party_id
          WHERE p.business_id = ?1 AND p.status = 'active' ORDER BY p.payment_date DESC, p.created_at DESC LIMIT 5",
        &[&biz],
    )?;
    let low_stock = rows_json(
        conn,
        "SELECT id, name, unit, stock_milli, min_stock_milli FROM products
          WHERE business_id = ?1 AND archived_at IS NULL AND track_stock = 1 AND min_stock_milli > 0 AND stock_milli <= min_stock_milli
          ORDER BY stock_milli - min_stock_milli LIMIT 10",
        &[&biz],
    )?;
    let monthly = monthly_series(conn, biz, &to)?;
    Ok(json!({
        "from": from, "to": to,
        "revenue": sales["revenue"], "revenue_excl_tax": revenue_ex, "invoices": sales["invoices"],
        "purchases": purchases, "expenses": expenses,
        "collections": collections, "paid_out": paid_out,
        "cost_of_goods": cogs,
        "gross_margin": revenue_ex - cogs,
        "profit_estimate": revenue_ex - cogs - expenses,
        "receivables": balances["receivables"], "payables": balances["payables"], "overdue": overdue,
        "counts": counts,
        "recent_invoices": recent_invoices, "recent_payments": recent_payments, "low_stock": low_stock,
        "monthly": monthly,
    }))
}

/// Revenue, purchases and expenses for the 12 months up to `to`: one indexed range scan per
/// source, grouped by month, instead of a query per month.
fn monthly_series(conn: &Connection, biz: &str, to: &str) -> CoreResult<Vec<Value>> {
    let to_date = v::parse_date("to", to)?;
    let first = chrono::NaiveDate::from_ymd_opt(to_date.year(), to_date.month(), 1).expect("valid")
        - chrono::Months::new(11);
    let from = first.to_string();
    let mut months: Vec<(String, Paise, Paise, Paise)> = (0..12)
        .map(|i| {
            (
                (first + chrono::Months::new(i)).format("%Y-%m").to_string(),
                0,
                0,
                0,
            )
        })
        .collect();
    let docs = rows_json(
        conn,
        &format!(
            "SELECT substr(d.doc_date, 1, 7) AS month,
                    sum(CASE WHEN d.doc_type IN ('sales_invoice', 'credit_note') THEN {SALES_SIGN} * d.grand_total ELSE 0 END) AS revenue,
                    sum(CASE WHEN d.doc_type IN ('purchase_invoice', 'debit_note') THEN {PURCHASE_SIGN} * d.grand_total ELSE 0 END) AS purchases
               FROM documents d
              WHERE d.business_id = ?1 AND d.status = 'final' AND d.doc_date BETWEEN ?2 AND ?3
                AND d.doc_type IN ('sales_invoice', 'credit_note', 'purchase_invoice', 'debit_note')
              GROUP BY month"
        ),
        &[&biz, &from, &to],
    )?;
    let exp = rows_json(
        conn,
        "SELECT substr(expense_date, 1, 7) AS month, sum(amount) AS expenses FROM expenses
          WHERE business_id = ?1 AND status = 'active' AND expense_date BETWEEN ?2 AND ?3 GROUP BY month",
        &[&biz, &from, &to],
    )?;
    for m in months.iter_mut() {
        if let Some(r) = docs.iter().find(|r| r["month"] == m.0.as_str()) {
            m.1 = r["revenue"].as_i64().unwrap_or(0);
            m.2 = r["purchases"].as_i64().unwrap_or(0);
        }
        if let Some(r) = exp.iter().find(|r| r["month"] == m.0.as_str()) {
            m.3 = r["expenses"].as_i64().unwrap_or(0);
        }
    }
    Ok(months
        .into_iter()
        .map(|(month, revenue, purchases, expenses)| json!({"month": month, "revenue": revenue, "purchases": purchases, "expenses": expenses}))
        .collect())
}

pub const REPORTS: [&str; 22] = [
    "sales_register",
    "sales_by_period",
    "sales_by_product",
    "sales_by_customer",
    "sales_by_payment_mode",
    "gst_summary",
    "hsn_summary",
    "purchase_register",
    "purchases_by_supplier",
    "purchases_by_product",
    "purchases_by_period",
    "stock_summary",
    "stock_movement_summary",
    "low_stock",
    "expiring_batches",
    "receivables",
    "payables",
    "cash_flow",
    "expense_summary",
    "profit_estimate",
    "daily_collection",
    "trial_balance",
];

pub fn report(conn: &Connection, biz: &str, name: &str, p: &Period) -> CoreResult<Value> {
    let (from, to) = p.bounds()?;
    let rows = match name {
        "sales_register" | "purchase_register" => {
            let types = if name == "sales_register" { "('sales_invoice', 'credit_note')" } else { "('purchase_invoice', 'debit_note')" };
            rows_json(conn, &format!(
                "SELECT doc_date, number, doc_type, party_name, party_gstin, status, taxable_total, cgst_total, sgst_total,
                        igst_total, cess_total, round_off, grand_total, amount_paid, balance_due
                   FROM documents WHERE business_id = ?1 AND doc_type IN {types} AND doc_date BETWEEN ?2 AND ?3
                  ORDER BY doc_date, number"), &[&biz, &from, &to])?
        }
        "sales_by_period" | "purchases_by_period" => {
            let (types, sign) = if name == "sales_by_period" { ("('sales_invoice', 'credit_note')", SALES_SIGN) } else { ("('purchase_invoice', 'debit_note')", PURCHASE_SIGN) };
            let bucket = p.bucket("d.doc_date")?;
            rows_json(conn, &format!(
                "SELECT {bucket} AS period, count(*) AS documents, sum({sign} * d.taxable_total) AS taxable,
                        sum({sign} * (d.cgst_total + d.sgst_total + d.igst_total + d.cess_total)) AS tax,
                        sum({sign} * d.grand_total) AS total
                   FROM documents d WHERE d.business_id = ?1 AND d.status = 'final' AND d.doc_type IN {types}
                    AND d.doc_date BETWEEN ?2 AND ?3 GROUP BY period ORDER BY period"), &[&biz, &from, &to])?
        }
        "sales_by_product" | "purchases_by_product" => {
            let (types, sign) = if name == "sales_by_product" { ("('sales_invoice', 'credit_note')", SALES_SIGN) } else { ("('purchase_invoice', 'debit_note')", PURCHASE_SIGN) };
            rows_json(conn, &format!(
                "SELECT coalesce(l.product_id, '') AS product_id, l.description AS name, l.unit,
                        sum({sign} * l.qty_milli) AS qty_milli, sum({sign} * l.taxable) AS taxable, sum({sign} * l.total) AS total,
                        sum({sign} * (l.taxable - l.unit_cost * l.qty_milli / 1000)) AS margin
                   FROM document_lines l JOIN documents d ON d.id = l.document_id AND l.revision = d.revision
                  WHERE d.business_id = ?1 AND d.status = 'final' AND d.doc_type IN {types} AND l.is_charge = 0
                    AND d.doc_date BETWEEN ?2 AND ?3
                  GROUP BY coalesce(l.product_id, l.description) ORDER BY total DESC LIMIT ?4"),
                &[&biz, &from, &to, &p.limit.unwrap_or(500)])?
        }
        "sales_by_customer" | "purchases_by_supplier" => {
            let (types, sign) = if name == "sales_by_customer" { ("('sales_invoice', 'credit_note')", SALES_SIGN) } else { ("('purchase_invoice', 'debit_note')", PURCHASE_SIGN) };
            rows_json(conn, &format!(
                "SELECT coalesce(d.party_id, '') AS party_id, d.party_name, count(*) AS documents,
                        sum({sign} * d.grand_total) AS total, sum(CASE WHEN d.balance_due > 0 THEN {sign} * d.balance_due ELSE 0 END) AS due
                   FROM documents d WHERE d.business_id = ?1 AND d.status = 'final' AND d.doc_type IN {types}
                    AND d.doc_date BETWEEN ?2 AND ?3
                  GROUP BY coalesce(d.party_id, d.party_name) ORDER BY total DESC LIMIT ?4"),
                &[&biz, &from, &to, &p.limit.unwrap_or(500)])?
        }
        "sales_by_payment_mode" | "daily_collection" => rows_json(conn,
            "SELECT mode, direction, is_refund, count(*) AS payments, sum(amount) AS amount FROM payments
              WHERE business_id = ?1 AND status = 'active' AND payment_date BETWEEN ?2 AND ?3
              GROUP BY mode, direction, is_refund ORDER BY direction, amount DESC", &[&biz, &from, &to])?,
        "gst_summary" => rows_json(conn,
            "SELECT CASE WHEN d.doc_type IN ('sales_invoice', 'credit_note') THEN 'output' ELSE 'input' END AS side,
                    CASE WHEN d.tax_mode = 'gst' AND l.tax_category = 'taxable' THEN l.gst_rate_bp ELSE 0 END AS rate_bp,
                    sum(CASE WHEN d.doc_type IN ('credit_note', 'debit_note') THEN -1 ELSE 1 END * l.taxable) AS taxable,
                    sum(CASE WHEN d.doc_type IN ('credit_note', 'debit_note') THEN -1 ELSE 1 END * l.cgst) AS cgst,
                    sum(CASE WHEN d.doc_type IN ('credit_note', 'debit_note') THEN -1 ELSE 1 END * l.sgst) AS sgst,
                    sum(CASE WHEN d.doc_type IN ('credit_note', 'debit_note') THEN -1 ELSE 1 END * l.igst) AS igst,
                    sum(CASE WHEN d.doc_type IN ('credit_note', 'debit_note') THEN -1 ELSE 1 END * l.cess) AS cess
               FROM document_lines l JOIN documents d ON d.id = l.document_id AND l.revision = d.revision
              WHERE d.business_id = ?1 AND d.status = 'final'
                AND d.doc_type IN ('sales_invoice', 'credit_note', 'purchase_invoice', 'debit_note')
                AND d.doc_date BETWEEN ?2 AND ?3
              GROUP BY side, rate_bp ORDER BY side DESC, rate_bp", &[&biz, &from, &to])?,
        "hsn_summary" => rows_json(conn,
            "SELECT coalesce(l.hsn_sac, '') AS hsn_sac, l.unit, l.gst_rate_bp AS rate_bp,
                    sum(CASE d.doc_type WHEN 'credit_note' THEN -1 ELSE 1 END * l.qty_milli) AS qty_milli,
                    sum(CASE d.doc_type WHEN 'credit_note' THEN -1 ELSE 1 END * l.total) AS total,
                    sum(CASE d.doc_type WHEN 'credit_note' THEN -1 ELSE 1 END * l.taxable) AS taxable,
                    sum(CASE d.doc_type WHEN 'credit_note' THEN -1 ELSE 1 END * l.cgst) AS cgst,
                    sum(CASE d.doc_type WHEN 'credit_note' THEN -1 ELSE 1 END * l.sgst) AS sgst,
                    sum(CASE d.doc_type WHEN 'credit_note' THEN -1 ELSE 1 END * l.igst) AS igst,
                    sum(CASE d.doc_type WHEN 'credit_note' THEN -1 ELSE 1 END * l.cess) AS cess
               FROM document_lines l JOIN documents d ON d.id = l.document_id AND l.revision = d.revision
              WHERE d.business_id = ?1 AND d.status = 'final' AND d.doc_type IN ('sales_invoice', 'credit_note')
                AND d.doc_date BETWEEN ?2 AND ?3
              GROUP BY hsn_sac, l.unit, l.gst_rate_bp ORDER BY hsn_sac", &[&biz, &from, &to])?,
        "stock_summary" => rows_json(conn,
            "SELECT p.id, p.name, p.sku, p.unit, c.name AS category, p.stock_milli, p.avg_cost,
                    p.stock_milli * p.avg_cost / 1000 AS value, p.selling_price, p.min_stock_milli
               FROM products p LEFT JOIN categories c ON c.id = p.category_id
              WHERE p.business_id = ?1 AND p.archived_at IS NULL AND p.track_stock = 1 ORDER BY p.name COLLATE NOCASE", &[&biz])?,
        "stock_movement_summary" => rows_json(conn,
            "SELECT m.kind, count(*) AS movements, sum(m.qty_milli) AS qty_milli, sum(m.qty_milli * m.unit_cost / 1000) AS value
               FROM stock_movements m WHERE m.business_id = ?1 AND m.movement_date BETWEEN ?2 AND ?3
              GROUP BY m.kind ORDER BY m.kind", &[&biz, &from, &to])?,
        "low_stock" => rows_json(conn,
            "SELECT id, name, unit, stock_milli, min_stock_milli, purchase_price FROM products
              WHERE business_id = ?1 AND archived_at IS NULL AND track_stock = 1 AND min_stock_milli > 0
                AND stock_milli <= min_stock_milli ORDER BY name COLLATE NOCASE", &[&biz])?,
        "expiring_batches" => {
            let until = (today() + chrono::Duration::days(p.days.unwrap_or(90))).to_string();
            rows_json(conn,
                "SELECT p.name, b.batch_no, b.expiry_date, b.stock_milli, b.expiry_date < date('now') AS expired
                   FROM batches b JOIN products p ON p.id = b.product_id
                  WHERE p.business_id = ?1 AND b.stock_milli > 0 AND b.expiry_date IS NOT NULL AND b.expiry_date <= ?2
                  ORDER BY b.expiry_date", &[&biz, &until])?
        }
        "receivables" | "payables" => {
            let cond = if name == "receivables" { "bal > 0" } else { "bal < 0" };
            rows_json(conn, &format!(
                "SELECT * FROM (SELECT p.id, p.name, p.phone, p.credit_limit,
                        coalesce((SELECT sum(l.debit - l.credit) FROM journal_lines l
                                   WHERE l.party_id = p.id AND l.account_code IN ('1100', '2000')), 0) AS bal,
                        (SELECT min(d.due_date) FROM documents d WHERE d.party_id = p.id AND d.status = 'final'
                            AND d.balance_due > 0) AS oldest_due
                   FROM parties p WHERE p.business_id = ?1) WHERE {cond} ORDER BY abs(bal) DESC"), &[&biz])?
        }
        "cash_flow" => {
            let mut out = Vec::new();
            for (acct, label) in [(code::CASH, "Cash"), (code::BANK, "Bank / UPI / card")] {
                let opening = scalar(conn,
                    "SELECT sum(l.debit - l.credit) FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
                      WHERE l.business_id = ?1 AND l.account_code = ?2 AND e.entry_date < ?3", &[&biz, &acct, &from])?;
                let flows = rows_json(conn,
                    "SELECT e.source_type, sum(l.debit) AS inflow, sum(l.credit) AS outflow
                       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
                      WHERE l.business_id = ?1 AND l.account_code = ?2 AND e.entry_date BETWEEN ?3 AND ?4
                      GROUP BY e.source_type", &[&biz, &acct, &from, &to])?;
                let net = accounting::account_movement(conn, biz, acct, &from, &to)?;
                out.push(json!({"account": label, "opening": opening, "flows": flows, "net": net, "closing": opening + net}));
            }
            out
        }
        "expense_summary" => rows_json(conn,
            "SELECT category, count(*) AS entries, sum(amount) AS amount FROM expenses
              WHERE business_id = ?1 AND status = 'active' AND expense_date BETWEEN ?2 AND ?3
              GROUP BY category ORDER BY amount DESC", &[&biz, &from, &to])?,
        "profit_estimate" => {
            let d = dashboard(conn, biz, p)?;
            vec![json!({
                "revenue_excl_tax": d["revenue_excl_tax"], "cost_of_goods": d["cost_of_goods"],
                "gross_margin": d["gross_margin"], "expenses": d["expenses"], "profit_estimate": d["profit_estimate"],
                "note": "Estimate: revenue less moving-average cost of goods sold and recorded expenses. Not a statutory profit and loss statement."
            })]
        }
        "trial_balance" => accounting::trial_balance(conn, biz, Some(&to))?
            .into_iter()
            .filter(|a| a.debit != 0 || a.credit != 0)
            .map(|a| serde_json::to_value(a).unwrap_or(Value::Null))
            .collect(),
        _ => return Err(CoreError::field("report", format!("Unknown report {name}"))),
    };
    Ok(json!({"report": name, "from": from, "to": to, "rows": rows}))
}
