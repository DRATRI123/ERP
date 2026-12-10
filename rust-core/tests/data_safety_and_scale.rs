//! Data safety (history cannot be deleted, interrupted writes leave nothing behind) and
//! behaviour with large datasets.
//!
//! `cargo test --release --test data_safety_and_scale -- --ignored` runs the full-size targets
//! from the brief (10 000 products, 50 000 customers, 100 000 invoices). They are test targets,
//! not guaranteed performance claims; numbers from this machine are in docs/mobile/testing.

mod common;

use std::time::Instant;

use billing_core::database::{self, DbKey, Tx};
use common::*;
use serde_json::json;

#[test]
fn financial_history_cannot_be_deleted_even_with_raw_sql() {
    let mut c = setup();
    let t = today();
    c.b("document.create", json!({"document": {"doc_type": "sales_invoice", "doc_date": t,
        "lines": [{"description": "Fee", "qty": 1_000, "unit_price": 10_000}], "payments": [{"mode": "cash", "amount": 10_000}]}}));
    c.ok("engine.close", json!({}));
    let conn = database::open(&c.dir.path().join("app.db"), &DbKey::RawHex(KEY.into())).unwrap();
    for sql in [
        "DELETE FROM documents",
        "DELETE FROM document_lines",
        "DELETE FROM payments",
        "DELETE FROM payment_allocations",
        "DELETE FROM journal_entries",
        "DELETE FROM journal_lines",
        "UPDATE journal_lines SET debit = debit + 1",
    ] {
        assert!(conn.execute(sql, []).is_err(), "{sql} should be refused");
    }
}

#[test]
fn interrupted_transaction_leaves_nothing_behind() {
    let dir = tempfile::tempdir().unwrap();
    let conn = database::open(&dir.path().join("a.db"), &DbKey::RawHex(KEY.into())).unwrap();
    let biz = billing_core::masters::business::create(
        &conn,
        &billing_core::masters::business::BusinessInput {
            name: "T".into(),
            state_code: "24".into(),
            ..Default::default()
        },
    )
    .unwrap();
    {
        let tx = Tx::begin(&conn).unwrap();
        billing_core::masters::parties::create(
            &tx,
            &biz.id,
            &billing_core::masters::parties::PartyInput {
                kind: "customer".into(),
                name: "Gone".into(),
                opening_balance: 500,
                ..Default::default()
            },
        )
        .unwrap();
        // dropped without commit: simulates a crash between writes
    }
    let n: i64 = conn
        .query_row("SELECT count(*) FROM parties", [], |r| r.get(0))
        .unwrap();
    assert_eq!(n, 0);
    let j: i64 = conn
        .query_row("SELECT count(*) FROM journal_entries", [], |r| r.get(0))
        .unwrap();
    assert_eq!(j, 0);
    assert!(database::integrity_check(&conn).unwrap().ok);
}

const RATES: [i64; 4] = [0, 500, 1200, 1800];

fn load(products: usize, customers: usize, invoices: usize) {
    let mut c = setup();
    let t = today();
    let start = Instant::now();
    let rows: Vec<_> = (0..products)
        .map(|i| json!({"name": format!("Product {i:05}"), "sku": format!("SKU{i:05}"), "barcode": format!("89{i:011}"),
                        "selling_price": 1_000 + (i % 500) as i64 * 10, "purchase_price": 600, "gst_rate_bp": RATES[i % 4],
                        "opening_stock": 1_000_000}))
        .collect();
    for chunk in rows.chunks(2_000) {
        c.b("import.products.commit", json!({"rows": chunk}));
    }
    let products_s = start.elapsed();
    let start = Instant::now();
    let rows: Vec<_> = (0..customers)
        .map(|i| json!({"kind": "customer", "name": format!("Customer {i:05}"), "phone": format!("9{:09}", i)}))
        .collect();
    for chunk in rows.chunks(5_000) {
        c.b("import.parties.commit", json!({"rows": chunk}));
    }
    let customers_s = start.elapsed();
    let ids: Vec<String> = c
        .b("party.list", json!({"query": {"limit": 500}}))
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["id"].as_str().unwrap().to_string())
        .collect();
    let pids: Vec<String> = c
        .b("product.list", json!({"query": {"limit": 500}}))
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["id"].as_str().unwrap().to_string())
        .collect();

    let start = Instant::now();
    for i in 0..invoices {
        c.b("document.create", json!({"document": {"doc_type": "sales_invoice", "doc_date": t, "party_id": ids[i % ids.len()],
            "lines": [{"product_id": pids[i % pids.len()], "qty": 2_000}, {"product_id": pids[(i * 7) % pids.len()], "qty": 1_000}]}}));
    }
    let inv_s = start.elapsed();

    let start = Instant::now();
    let found = c.b(
        "product.list",
        json!({"query": {"search": "Product 0999", "limit": 20}}),
    );
    assert!(!found.as_array().unwrap().is_empty());
    let code = c.b(
        "product.find_by_code",
        json!({"code": format!("89{:011}", products - 1)}),
    );
    assert_eq!(code["sku"], format!("SKU{:05}", products - 1));
    c.b(
        "party.find_by_phone",
        json!({"phone": format!("9{:09}", customers - 1)}),
    );
    let search_ms = start.elapsed().as_millis();
    let start = Instant::now();
    let dash = c.b("dashboard.get", json!({}));
    let dash_ms = start.elapsed().as_millis();
    assert_eq!(dash["invoices"], invoices as i64);
    let start = Instant::now();
    c.b(
        "report.get",
        json!({"name": "sales_by_product", "group": "month"}),
    );
    let report_ms = start.elapsed().as_millis();
    let start = Instant::now();
    let page = c.b(
        "document.list",
        json!({"query": {"limit": 50, "offset": invoices as i64 / 2}}),
    );
    assert_eq!(page.as_array().unwrap().len(), 50);
    let list_ms = start.elapsed().as_millis();
    c.integrity_ok();
    eprintln!(
        "scale {products} products {:?} | {customers} customers {:?} | {invoices} invoices {:?} ({:.2} ms each) | search {search_ms} ms | dashboard {dash_ms} ms | report {report_ms} ms | page {list_ms} ms",
        products_s, customers_s, inv_s, inv_s.as_secs_f64() * 1000.0 / invoices.max(1) as f64
    );
}

#[test]
fn moderate_dataset() {
    load(10_000, 5_000, 1_000);
}

#[test]
#[ignore = "full-size target from the brief; run with --release -- --ignored"]
fn full_size_dataset() {
    load(10_000, 50_000, 100_000);
}
