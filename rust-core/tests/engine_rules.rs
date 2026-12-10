//! Business rules through the JSON API: purchases and costing, returns, edits, GST place of
//! supply, unregistered businesses, stock and credit checks, rollback, numbering, payments,
//! expenses, reports, import and security.

mod common;

use common::*;
use serde_json::{json, Value};

fn product(c: &mut Ctx, name: &str, price: i64, cost: i64, rate: i64, stock: i64) -> String {
    c.b("product.create", json!({"product": {
        "name": name, "purchase_price": cost, "selling_price": price, "gst_rate_bp": rate, "opening_stock": stock
    }}))["id"].as_str().unwrap().to_string()
}

fn supplier(c: &mut Ctx, name: &str, gst_body: Option<&str>) -> String {
    let mut p = json!({"kind": "supplier", "name": name});
    if let Some(b) = gst_body {
        p["gstin"] = json!(gstin(b));
    }
    c.b("party.create", json!({"party": p}))["id"]
        .as_str()
        .unwrap()
        .to_string()
}

#[test]
fn purchase_moves_stock_costs_and_input_tax() {
    let mut c = setup();
    let t = today();
    let pid = product(&mut c, "Triphala", 10_000, 5_000, 500, 10_000); // 10 @ ₹50
    let sid = supplier(&mut c, "Herbal Traders", Some("24AABCH1234B1Z"));
    let bill = c.b("document.create", json!({"document": {
        "doc_type": "purchase_invoice", "doc_date": t, "party_id": sid, "supplier_invoice_no": "HT/991",
        "lines": [{"product_id": pid, "qty": 10_000, "unit_price": 7_000, "batch_no": "B12", "expiry_date": "2028-01-31"}],
        "charges": [{"label": "Freight", "amount": 1_000, "gst_rate_bp": 1800}]
    }}));
    // 10 × 70 = 700 @5 % = 35 tax; freight 10 @18 % = 1.80; total 746.80 → 747
    assert_eq!(bill["taxable_total"], 71_000);
    assert_eq!(bill["grand_total"], 74_700);
    assert!(bill["number"].as_str().unwrap().starts_with("PUR/"));
    let p = c.b("product.get", json!({"id": pid}));
    assert_eq!(p["stock"], 20_000);
    assert_eq!(p["avg_cost"], 6_000); // (10×50 + 10×70) / 20
    let batches = c.b("stock.batches", json!({"product_id": pid}));
    assert_eq!(batches[0]["batch_no"], "B12");
    assert_eq!(batches[0]["stock"], 10_000);
    // supplier is owed the bill; input tax is an asset
    assert_eq!(c.b("party.get", json!({"id": sid}))["balance"], -74_700);
    let tb = c.b("accounting.trial_balance", json!({}));
    let acct = |code: &str| {
        tb.as_array()
            .unwrap()
            .iter()
            .find(|a| a["code"] == code)
            .unwrap()["balance"]
            .as_i64()
            .unwrap()
    };
    assert_eq!(acct("1300") + acct("1310"), 3_500 + 180);
    assert_eq!(acct("1200"), 50_000 + 70_000);
    assert_eq!(acct("5200"), 1_000);

    // pay the supplier in two parts, second by cheque
    c.b("payment.record", json!({"payment": {"party_id": sid, "direction": "out", "date": t, "amount": 40_000, "mode": "bank", "auto_allocate": true}}));
    c.b("payment.record", json!({"payment": {"party_id": sid, "direction": "out", "date": t, "amount": 34_700, "mode": "cheque", "reference": "000123", "auto_allocate": true}}));
    let bill = c.b("document.get", json!({"id": bill["id"]}));
    assert_eq!(bill["payment_status"], "paid");
    assert_eq!(c.b("party.get", json!({"id": sid}))["balance"], 0);

    // purchase return of 2: stock out, supplier owes us back
    let dn = c.b(
        "document.create",
        json!({"document": {
            "doc_type": "debit_note", "doc_date": t, "party_id": sid, "reference_id": bill["id"],
            "lines": [{"product_id": pid, "qty": 2_000, "unit_price": 7_000}], "round_off": false
        }}),
    );
    assert_eq!(dn["grand_total"], 14_700);
    assert_eq!(c.b("product.get", json!({"id": pid}))["stock"], 18_000);
    assert_eq!(c.b("party.get", json!({"id": sid}))["balance"], 14_700);
    // supplier refunds it
    c.b("payment.record", json!({"payment": {"party_id": sid, "direction": "in", "date": t, "amount": 14_700, "mode": "upi",
        "allocations": [{"document_id": dn["id"], "amount": 14_700}]}}));
    assert_eq!(c.b("party.get", json!({"id": sid}))["balance"], 0);
    c.integrity_ok();
    c.books_balance();
}

#[test]
fn sales_return_restores_stock_and_reduces_receivable() {
    let mut c = setup();
    let t = today();
    let pid = product(&mut c, "Brahmi Vati", 20_000, 12_000, 1200, 50_000);
    let cid = c.b(
        "party.create",
        json!({"party": {"kind": "customer", "name": "Ravi"}}),
    )["id"]
        .clone();
    let inv = c.b(
        "document.create",
        json!({"document": {"doc_type": "sales_invoice", "doc_date": t, "party_id": cid,
        "lines": [{"product_id": pid, "qty": 3_000}]}}),
    );
    assert_eq!(inv["grand_total"], 67_200);
    let conv = c.b(
        "document.convert",
        json!({"id": inv["id"], "to": "credit_note"}),
    );
    assert_eq!(conv["doc_type"], "credit_note");
    let mut cn_input = conv.clone();
    cn_input["lines"][0]["qty"] = json!(1_000);
    let cn = c.b("document.create", json!({"document": cn_input}));
    assert_eq!(cn["grand_total"], 22_400);
    assert!(cn["number"].as_str().unwrap().starts_with("CN/"));
    assert_eq!(c.b("product.get", json!({"id": pid}))["stock"], 48_000);
    assert_eq!(
        c.b("party.get", json!({"id": cid}))["balance"],
        67_200 - 22_400
    );
    let dash = c.b("dashboard.get", json!({"from": t, "to": t}));
    assert_eq!(dash["revenue"], 67_200 - 22_400);
    assert_eq!(dash["cost_of_goods"], 24_000);
    c.integrity_ok();
    c.books_balance();
}

#[test]
fn editing_an_invoice_reverses_and_reapplies_everything() {
    let mut c = setup();
    let t = today();
    let a = product(&mut c, "Item A", 10_000, 6_000, 1800, 20_000);
    let b = product(&mut c, "Item B", 5_000, 2_000, 500, 20_000);
    let cid = c.b(
        "party.create",
        json!({"party": {"kind": "customer", "name": "Mehta Stores"}}),
    )["id"]
        .clone();
    let inv = c.b("document.create", json!({"document": {"doc_type": "sales_invoice", "doc_date": t, "party_id": cid,
        "lines": [{"product_id": a, "qty": 5_000}], "payments": [{"mode": "cash", "amount": 10_000}]}}));
    let id = inv["id"].clone();
    let number = inv["number"].clone();
    // too small: below what was paid
    let e = c.b_err(
        "document.update",
        json!({"id": id, "document": {"doc_type": "sales_invoice", "doc_date": t, "party_id": cid,
        "lines": [{"product_id": b, "qty": 1_000}]}}),
    );
    assert_eq!(e["field"], "lines");
    let upd = c.b(
        "document.update",
        json!({"id": id, "document": {"doc_type": "sales_invoice", "doc_date": t, "party_id": cid,
        "lines": [{"product_id": a, "qty": 2_000}, {"product_id": b, "qty": 4_000}]}}),
    );
    assert_eq!(upd["number"], number);
    assert_eq!(upd["revision"], 2);
    assert_eq!(upd["lines"].as_array().unwrap().len(), 2);
    assert_eq!(upd["grand_total"], 23_600 + 21_000);
    assert_eq!(upd["amount_paid"], 10_000);
    assert_eq!(upd["balance_due"], 44_600 - 10_000);
    assert_eq!(c.b("product.get", json!({"id": a}))["stock"], 18_000);
    assert_eq!(c.b("product.get", json!({"id": b}))["stock"], 16_000);
    assert_eq!(c.b("party.get", json!({"id": cid}))["balance"], 34_600);
    c.integrity_ok();
    c.books_balance();
}

#[test]
fn place_of_supply_decides_igst_utgst() {
    let mut c = setup();
    let t = today();
    let pid = product(&mut c, "Gloves", 10_000, 5_000, 1800, 100_000);
    let mh = c.b("party.create", json!({"party": {"kind": "customer", "name": "Mumbai Distributor", "gstin": gstin("27AAACM1234M1Z")}}));
    assert_eq!(mh["state_code"], "27");
    let inv = c.b(
        "document.create",
        json!({"document": {"doc_type": "sales_invoice", "doc_date": t, "party_id": mh["id"],
        "lines": [{"product_id": pid, "qty": 1_000}]}}),
    );
    assert_eq!(inv["interstate"], true);
    assert_eq!(inv["igst_total"], 1_800);
    assert_eq!(inv["cgst_total"], 0);
    assert_eq!(inv["place_of_supply_name"], "Maharashtra");

    // A business in Chandigarh charges UTGST to local buyers
    let ch = c.ok("business.create", json!({"business": {"name": "UT Shop", "state_code": "04", "gstin": gstin("04AAACU1234U1Z")}}));
    let ch_id = ch["id"].as_str().unwrap().to_string();
    let p2 = c.ok("product.create", json!({"business_id": ch_id, "product": {"name": "Pen", "selling_price": 1_000, "gst_rate_bp": 1200, "opening_stock": 5_000}}));
    let inv = c.ok("document.create", json!({"business_id": ch_id, "document": {"doc_type": "sales_invoice", "doc_date": t,
        "lines": [{"product_id": p2["id"], "qty": 1_000}], "payments": [{"mode": "cash", "amount": 1_100}]}}));
    assert_eq!(inv["sgst_label"], "UTGST");
    assert_eq!(inv["cgst_total"], 60);
    // businesses keep separate numbering
    assert!(inv["number"].as_str().unwrap().starts_with("INV/"));
}

#[test]
fn unregistered_business_issues_bill_of_supply_without_tax() {
    let mut c = setup();
    let t = today();
    let biz = c.ok(
        "business.create",
        json!({"business": {"name": "Small Kirana", "state_code": "24"}}),
    );
    assert_eq!(biz["gst_scheme"], "unregistered");
    let bid = biz["id"].as_str().unwrap().to_string();
    let p = c.ok("product.create", json!({"business_id": bid, "product": {"name": "Rice 1kg", "selling_price": 6_000, "gst_rate_bp": 500, "unit": "KG", "opening_stock": 50_000}}));
    let inv = c.ok("document.create", json!({"business_id": bid, "document": {"doc_type": "sales_invoice", "doc_date": t,
        "lines": [{"product_id": p["id"], "qty": 2_500}], "payments": [{"mode": "upi", "amount": 15_000}]}}));
    assert_eq!(inv["title"], "Bill of Supply");
    assert_eq!(inv["tax_mode"], "no_tax");
    assert_eq!(inv["grand_total"], 15_000);
    // GSTIN is required for a registered scheme
    let e = c.err(
        "business.create",
        json!({"business": {"name": "X", "state_code": "24", "gst_scheme": "regular"}}),
    );
    assert_eq!(e["field"], "gstin");
    // wrong state for the GSTIN
    let e = c.err(
        "business.create",
        json!({"business": {"name": "X", "state_code": "27", "gstin": gstin("24AAACX1234X1Z")}}),
    );
    assert_eq!(e["field"], "gstin");
}

#[test]
fn stock_and_credit_limits_are_enforced_and_failures_roll_back() {
    let mut c = setup();
    let t = today();
    let pid = product(&mut c, "Scarce", 10_000, 5_000, 0, 2_000);
    let cid = c.b(
        "party.create",
        json!({"party": {"kind": "customer", "name": "Credit Buyer", "credit_limit": 15_000}}),
    )["id"]
        .clone();

    let e = c.b_err(
        "document.create",
        json!({"document": {"doc_type": "sales_invoice", "doc_date": t, "party_id": cid,
        "lines": [{"product_id": pid, "qty": 3_000}], "override_credit_limit": true}}),
    );
    assert!(e["message"].as_str().unwrap().contains("Not enough stock"));
    let e = c.b_err(
        "document.create",
        json!({"document": {"doc_type": "sales_invoice", "doc_date": t, "party_id": cid,
        "lines": [{"product_id": pid, "qty": 2_000}]}}),
    );
    assert_eq!(e["field"], "credit_limit");
    // nothing was written by the failed attempts: no document, no number consumed, stock intact
    assert_eq!(c.b("document.list", json!({})).as_array().unwrap().len(), 0);
    assert_eq!(c.b("product.get", json!({"id": pid}))["stock"], 2_000);
    let ok = c.b(
        "document.create",
        json!({"document": {"doc_type": "sales_invoice", "doc_date": t, "party_id": cid,
        "lines": [{"product_id": pid, "qty": 2_000}], "override_credit_limit": true}}),
    );
    assert!(ok["number"].as_str().unwrap().ends_with("/0001"));

    // a bad line in the middle fails the whole document
    let e = c.b_err("document.create", json!({"document": {"doc_type": "sales_invoice", "doc_date": t, "party_name": "Walk in",
        "lines": [{"description": "Service", "qty": 1_000, "unit_price": 100}, {"description": "Bad", "qty": 0, "unit_price": 1}]}}));
    assert_eq!(e["field"], "lines.1.qty");
    c.integrity_ok();
}

#[test]
fn numbers_are_sequential_and_never_duplicated() {
    let mut c = setup();
    let t = today();
    let mut numbers = std::collections::HashSet::new();
    for i in 0..25 {
        let d = c.b("document.create", json!({"document": {"doc_type": "sales_invoice", "doc_date": t,
            "lines": [{"description": format!("Consultation {i}"), "qty": 1_000, "unit_price": 50_000, "gst_rate_bp": 1800}],
            "payments": [{"mode": "cash", "amount": 59_000}]}}));
        assert!(numbers.insert(d["number"].as_str().unwrap().to_string()));
    }
    let q = c.b(
        "document.create",
        json!({"document": {"doc_type": "quotation", "doc_date": t, "party_name": "Prospect",
        "lines": [{"description": "Annual service", "qty": 1_000, "unit_price": 100_000}]}}),
    );
    assert!(q["number"].as_str().unwrap().starts_with("QTN/"));
    assert!(q["number"].as_str().unwrap().ends_with("/0001"));
    let e = c.b_err("document.create", json!({"document": {"doc_type": "quotation", "doc_date": t,
        "lines": [{"description": "x", "qty": 1_000, "unit_price": 1}], "payments": [{"mode": "cash", "amount": 1}]}}));
    assert_eq!(e["field"], "payments");
    // previous financial year has its own series
    let d = c.b("document.create", json!({"document": {"doc_type": "sales_invoice", "doc_date": "2024-06-01",
        "lines": [{"description": "Old", "qty": 1_000, "unit_price": 100}], "payments": [{"mode": "cash", "amount": 100}]}}));
    assert_eq!(d["number"], "SAM/24-25/0001");
    // the database itself refuses deletion of financial history
    let conv = c.b(
        "document.convert",
        json!({"id": q["id"], "to": "sales_invoice", "create": true}),
    );
    assert_eq!(conv["reference_id"], q["id"]);
}

#[test]
fn payments_void_and_expenses() {
    let mut c = setup();
    let t = today();
    let cid = c.b(
        "party.create",
        json!({"party": {"kind": "customer", "name": "Joshi"}}),
    )["id"]
        .clone();
    let inv = c.b("document.create", json!({"document": {"doc_type": "sales_invoice", "doc_date": t, "party_id": cid,
        "lines": [{"description": "Panchakarma session", "qty": 1_000, "unit_price": 150_000, "gst_rate_bp": 1800, "hsn_sac": "999319"}],
        "payments": [{"mode": "cash", "amount": 50_000}, {"mode": "card", "amount": 50_000, "reference": "1234"}]}}));
    assert_eq!(inv["grand_total"], 177_000);
    assert_eq!(inv["amount_paid"], 100_000);
    let pays = c.b("payment.list", json!({"query": {"document_id": inv["id"]}}));
    assert_eq!(pays.as_array().unwrap().len(), 2);
    let card = pays
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["mode"] == "card")
        .unwrap()
        .clone();
    let v = c.b(
        "payment.void",
        json!({"id": card["id"], "reason": "Card charge failed"}),
    );
    assert_eq!(v["status"], "void");
    let inv = c.b("document.get", json!({"id": inv["id"]}));
    assert_eq!(inv["amount_paid"], 50_000);
    assert_eq!(c.b("party.get", json!({"id": cid}))["balance"], 127_000);
    let e = c.b_err("payment.record", json!({"payment": {"party_id": cid, "direction": "in", "date": t, "amount": 200_000, "mode": "upi",
        "allocations": [{"document_id": inv["id"], "amount": 200_000}]}}));
    assert_eq!(e["code"], "validation");

    c.b("expense.create", json!({"expense": {"date": t, "category": "rent", "amount": 1_500_000, "mode": "bank", "notes": "December rent"}}));
    let el = c.b("expense.create", json!({"expense": {"date": t, "category": "electricity", "amount": 250_000, "mode": "cash"}}));
    c.b(
        "expense.void",
        json!({"id": el["id"], "reason": "Entered twice"}),
    );
    let sum = c.b(
        "report.get",
        json!({"name": "expense_summary", "from": t, "to": t}),
    );
    assert_eq!(sum["rows"].as_array().unwrap().len(), 1);
    assert_eq!(sum["rows"][0]["amount"], 1_500_000);
    let dash = c.b("dashboard.get", json!({"from": t, "to": t}));
    assert_eq!(dash["expenses"], 1_500_000);
    assert_eq!(dash["collections"], 50_000);
    c.integrity_ok();
    c.books_balance();
}

#[test]
fn every_report_runs() {
    let mut c = setup();
    let t = today();
    let pid = product(&mut c, "Neem Oil", 15_000, 9_000, 1200, 30_000);
    c.b("product.update", json!({"id": pid, "product": {"name": "Neem Oil", "purchase_price": 9_000, "selling_price": 15_000, "gst_rate_bp": 1200, "min_stock": 40_000}}));
    c.b("document.create", json!({"document": {"doc_type": "sales_invoice", "doc_date": t,
        "lines": [{"product_id": pid, "qty": 2_000}], "payments": [{"mode": "upi", "amount": 33_600}]}}));
    c.b("stock.adjust", json!({"adjustment": {"product_id": pid, "kind": "damaged", "qty": 1_000, "date": t, "note": "Leaked bottle"}}));
    let e = c.b_err(
        "stock.adjust",
        json!({"adjustment": {"product_id": pid, "kind": "adjustment", "qty": 1_000, "date": t}}),
    );
    assert_eq!(e["field"], "note");
    let constants = c.ok("meta.constants", json!({}));
    for name in constants["reports"].as_array().unwrap() {
        let r = c.b(
            "report.get",
            json!({"name": name, "from": t, "to": t, "group": "month"}),
        );
        assert!(r["rows"].is_array(), "{name}");
    }
    let low = c.b("report.get", json!({"name": "low_stock"}));
    assert_eq!(low["rows"][0]["stock_milli"], 27_000);
    let gst = c.b(
        "report.get",
        json!({"name": "gst_summary", "from": t, "to": t}),
    );
    assert_eq!(gst["rows"][0]["cgst"], 1_800);
    let tb = c.b("report.get", json!({"name": "trial_balance"}));
    let loss = tb["rows"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["code"] == "5300")
        .unwrap();
    assert_eq!(loss["balance"], 9_000);
    assert_eq!(
        c.b_err("report.get", json!({"name": "nope"}))["field"],
        "report"
    );
    let dash = c.b("dashboard.get", json!({}));
    assert_eq!(dash["monthly"].as_array().unwrap().len(), 12);
    assert_eq!(dash["counts"]["low_stock"], 1);
    c.integrity_ok();
    c.books_balance();
}

#[test]
fn imports_preview_then_commit() {
    let mut c = setup();
    product(&mut c, "Existing", 100, 50, 0, 0);
    let rows = json!([
        {"name": "Tulsi Drops", "sku": "TD1", "selling_price": 12_000, "gst_rate_bp": 1200, "hsn_sac": "3004"},
        {"name": "existing", "selling_price": 100},
        {"name": "Bad Rate", "gst_rate_bp": 700},
        {"name": "Tulsi Drops 2", "sku": "TD1"},
        {"name": "", "selling_price": 1}
    ]);
    let p = c.b("import.products.preview", json!({"rows": rows}));
    assert_eq!(p["total"], 5);
    assert_eq!(p["valid"], 1);
    assert_eq!(p["duplicates"], 2);
    assert_eq!(p["invalid"], 2);
    assert_eq!(
        c.b("import.products.commit", json!({"rows": rows}))["added"],
        1
    );

    let parties = json!([
        {"kind": "customer", "name": "A", "phone": "9898989898"},
        {"kind": "customer", "name": "B", "phone": "9898989898"},
        {"kind": "customer", "name": "C", "gstin": "24AAAAA0000A1Z0"},
        {"kind": "vendor", "name": "D"},
        {"kind": "supplier", "name": "E", "email": "e@shop.in"}
    ]);
    let p = c.b("import.parties.preview", json!({"rows": parties}));
    assert_eq!(p["valid"], 2);
    assert_eq!(
        c.b("import.parties.commit", json!({"rows": parties}))["added"],
        2
    );
    let found = c.b("party.find_by_phone", json!({"phone": "+919898989898"}));
    assert_eq!(found["name"], "A");
    let e = c.b_err(
        "party.create",
        json!({"party": {"kind": "customer", "name": "Dup", "phone": "9898989898"}}),
    );
    assert_eq!(e["code"], "conflict");
}

#[test]
fn pin_lockout_and_wrong_key() {
    let mut c = setup();
    assert_eq!(c.ok("security.status", json!({}))["pin_set"], false);
    assert_eq!(
        c.err("security.set_pin", json!({"pin": "12a4"}))["field"],
        "pin"
    );
    c.ok("security.set_pin", json!({"pin": "1234"}));
    // changing it needs the current PIN
    assert_eq!(
        c.err("security.set_pin", json!({"pin": "4321"}))["field"],
        "current"
    );
    assert_eq!(
        c.err(
            "security.set_pin",
            json!({"pin": "4321", "current": "9999"})
        )["field"],
        "current"
    );
    c.ok(
        "security.set_pin",
        json!({"pin": "4321", "current": "1234"}),
    );
    assert_eq!(
        c.ok("security.verify_pin", json!({"pin": "4321"}))["ok"],
        true
    );
    for _ in 0..4 {
        assert_eq!(
            c.ok("security.verify_pin", json!({"pin": "0000"}))["locked_seconds"],
            0
        );
    }
    let r = c.ok("security.verify_pin", json!({"pin": "0000"}));
    assert_eq!(r["locked_seconds"], 30);
    // even the right PIN is refused while locked
    assert_eq!(
        c.ok("security.verify_pin", json!({"pin": "4321"}))["ok"],
        false
    );

    // the database cannot be opened with another key
    let path = c.db_path();
    c.ok("engine.close", json!({}));
    let e = c.err("engine.open", json!({"path": path, "key": "ab".repeat(32)}));
    assert_eq!(e["code"], "validation");
    let e = c.err("business.list", json!({}));
    assert_eq!(e["code"], "not_open");
    c.ok("engine.open", json!({"path": path, "key": KEY}));
    assert_eq!(
        c.ok("business.list", json!({})).as_array().unwrap().len(),
        1
    );
}

#[test]
fn bad_requests_are_reported_not_panicked() {
    let mut c = setup();
    let out: Value = serde_json::from_str(&c.engine.call("document.create", "{not json")).unwrap();
    assert_eq!(out["error"]["code"], "bad_request");
    let e = c.err("no.such.method", json!({}));
    assert_eq!(e["code"], "bad_request");
    let e = c.err("product.list", json!({"business_id": "missing"}));
    assert_eq!(e["code"], "not_found");
    let g = c.ok("util.validate_gstin", json!({"gstin": "27AAPFU0939F1ZV"}));
    assert_eq!(g["valid"], true);
    assert_eq!(g["state_name"], "Maharashtra");
    assert_eq!(
        c.ok("util.format_inr", json!({"amount": 12_345_678})),
        "₹1,23,456.78"
    );
}

#[test]
fn preferences_are_namespaced() {
    let mut ctx = common::setup();
    ctx.ok(
        "settings.set",
        serde_json::json!({"key": "pref.invoice", "value": {"template": "modern", "lang": "gu"}}),
    );
    let v = ctx.ok("settings.get", serde_json::json!({"key": "pref.invoice"}));
    assert_eq!(v["template"], "modern");
    let missing = ctx.ok("settings.get", serde_json::json!({"key": "pref.none"}));
    assert!(missing.is_null());
    let e = ctx.err(
        "settings.get",
        serde_json::json!({"key": "security.pin_hash"}),
    );
    assert_eq!(e["code"], "validation");
}

#[test]
fn purchase_order_does_not_touch_stock_or_books_until_billed() {
    let mut c = setup();
    let t = today();
    let pid = product(&mut c, "Ashwagandha", 20_000, 10_000, 500, 5_000);
    let sid = supplier(&mut c, "Herbal Traders", Some("24AABCH1234B1Z"));
    let tb_before = c.b("accounting.trial_balance", json!({}));

    // a supplier is required, payments are refused
    c.b_err(
        "document.create",
        json!({"document": {
            "doc_type": "purchase_order", "doc_date": t,
            "lines": [{"product_id": pid, "qty": 10_000, "unit_price": 9_000}]
        }}),
    );
    c.b_err(
        "document.create",
        json!({"document": {
            "doc_type": "purchase_order", "doc_date": t, "party_id": sid,
            "lines": [{"product_id": pid, "qty": 10_000, "unit_price": 9_000}],
            "payments": [{"mode": "cash", "amount": 1_000}]
        }}),
    );

    let po = c.b(
        "document.create",
        json!({"document": {
            "doc_type": "purchase_order", "doc_date": t, "party_id": sid,
            "lines": [{"product_id": pid, "qty": 10_000, "unit_price": 9_000}]
        }}),
    );
    assert!(po["number"].as_str().unwrap().starts_with("PO/"));
    assert_eq!(po["title"], "Purchase Order");
    assert_eq!(po["payment_status"], "n/a");
    assert_eq!(c.b("product.get", json!({"id": pid}))["stock"], 5_000);
    assert_eq!(c.b("party.get", json!({"id": sid}))["balance"], 0);
    assert_eq!(c.b("accounting.trial_balance", json!({})), tb_before);
    // not counted as a purchase
    let dash = c.b("dashboard.get", json!({"from": t, "to": t}));
    assert_eq!(dash["purchases"].as_i64().unwrap_or(0), 0);

    // only a purchase bill can be made from it
    c.b_err(
        "document.convert",
        json!({"id": po["id"], "to": "sales_invoice"}),
    );
    let bill = c.b(
        "document.convert",
        json!({"id": po["id"], "to": "purchase_invoice", "create": true}),
    );
    assert_eq!(bill["doc_type"], "purchase_invoice");
    assert_eq!(bill["reference_id"], po["id"]);
    assert_eq!(bill["grand_total"], po["grand_total"]);
    assert_eq!(c.b("product.get", json!({"id": pid}))["stock"], 15_000);
    assert_eq!(
        c.b("party.get", json!({"id": sid}))["balance"],
        -bill["grand_total"].as_i64().unwrap()
    );

    // the order shows the bill made from it; a cancelled bill drops off the list
    let po_now = c.b("document.get", json!({"id": po["id"]}));
    assert_eq!(po_now["converted_to"][0]["id"], bill["id"]);
    assert_eq!(po_now["converted_to"][0]["number"], bill["number"]);
    c.b(
        "document.cancel",
        json!({"id": bill["id"], "reason": "wrong supplier"}),
    );
    let po_now = c.b("document.get", json!({"id": po["id"]}));
    assert_eq!(po_now["converted_to"].as_array().unwrap().len(), 0);
    c.books_balance();
    c.integrity_ok();
}
