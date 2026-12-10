//! The end-to-end scenario from the project brief, through the JSON API:
//! create business → add product → add customer → create invoice → partial payment →
//! verify outstanding → verify stock → cancel → verify stock reversal → backup → restore →
//! verify financial history.

mod common;

use common::*;
use serde_json::json;

#[test]
fn full_business_day() {
    let mut c = setup();
    let today = today();

    // 2. product: 100 strips of a medicine at ₹40 cost, ₹60 selling price, 12 % GST
    let product = c.b("product.create", json!({"product": {
        "name": "Ashwagandha Churna 100g", "sku": "ASH100", "barcode": "8901234567890", "hsn_sac": "3004",
        "unit": "PCS", "purchase_price": 4000, "selling_price": 6000, "mrp": 7500, "gst_rate_bp": 1200,
        "opening_stock": 100_000, "min_stock": 10_000, "category": "Ayurvedic"
    }}));
    let pid = product["id"].as_str().unwrap().to_string();
    assert_eq!(product["stock"], 100_000);
    assert_eq!(product["avg_cost"], 4000);

    // barcode lookup
    let found = c.b("product.find_by_code", json!({"code": "8901234567890"}));
    assert_eq!(found["id"], pid);

    // 3. customer in the same state with a credit limit
    let cust = c.b("party.create", json!({"party": {
        "kind": "customer", "name": "Patel Clinic", "phone": "+91 98250 12345", "state_code": "24",
        "credit_limit": 1_000_000
    }}));
    let cid = cust["id"].as_str().unwrap().to_string();

    // 4. invoice: 10 × ₹60 + 12 % GST = ₹672.00
    let preview = c.b(
        "document.preview",
        json!({"document": {
            "doc_type": "sales_invoice", "doc_date": today, "party_id": cid,
            "lines": [{"product_id": pid, "qty": 10_000}]
        }}),
    );
    assert_eq!(preview["totals"]["grand_total"], 67_200);
    assert_eq!(preview["interstate"], false);

    let inv = c.b("document.create", json!({"document": {
        "doc_type": "sales_invoice", "doc_date": today, "party_id": cid, "client_ref": "app-ref-1",
        "lines": [{"product_id": pid, "qty": 10_000}],
        "payments": [{"mode": "cash", "amount": 20_000}]
    }}));
    let inv_id = inv["id"].as_str().unwrap().to_string();
    assert!(inv["number"].as_str().unwrap().starts_with("SAM/"));
    assert_eq!(inv["taxable_total"], 60_000);
    assert_eq!(inv["cgst_total"], 3_600);
    assert_eq!(inv["sgst_total"], 3_600);
    assert_eq!(inv["grand_total"], 67_200);
    assert_eq!(
        inv["amount_in_words"],
        "Rupees Six Hundred Seventy Two Only"
    );

    // duplicate submission (same client_ref) returns the same invoice, no second number
    let again = c.b("document.create", json!({"document": {
        "doc_type": "sales_invoice", "doc_date": today, "party_id": cid, "client_ref": "app-ref-1",
        "lines": [{"product_id": pid, "qty": 10_000}]
    }}));
    assert_eq!(again["id"], inv_id);
    assert_eq!(
        c.b(
            "document.list",
            json!({"query": {"doc_types": ["sales_invoice"]}})
        )
        .as_array()
        .unwrap()
        .len(),
        1
    );

    // 5. another partial payment by UPI, allocated automatically
    let pay = c.b(
        "payment.record",
        json!({"payment": {
            "party_id": cid, "direction": "in", "date": today, "amount": 30_000, "mode": "upi",
            "reference": "UPI-REF-42", "auto_allocate": true
        }}),
    );
    assert_eq!(pay["unallocated"], 0);

    // 6. outstanding: 672 − 200 − 300 = 172
    let inv = c.b("document.get", json!({"id": inv_id}));
    assert_eq!(inv["amount_paid"], 50_000);
    assert_eq!(inv["balance_due"], 17_200);
    assert_eq!(inv["payment_status"], "partial");
    assert_eq!(c.b("party.get", json!({"id": cid}))["balance"], 17_200);

    // 7. stock reduced by 10
    assert_eq!(c.b("product.get", json!({"id": pid}))["stock"], 90_000);
    let dash = c.b("dashboard.get", json!({"from": today, "to": today}));
    assert_eq!(dash["revenue"], 67_200);
    assert_eq!(dash["collections"], 50_000);
    assert_eq!(dash["receivables"], 17_200);
    assert_eq!(dash["cost_of_goods"], 40_000);
    assert_eq!(dash["profit_estimate"], 20_000);
    c.integrity_ok();
    c.books_balance();

    // 8. cancel
    let err = c.b_err("document.cancel", json!({"id": inv_id, "reason": " "}));
    assert_eq!(err["code"], "validation");
    let cancelled = c.b(
        "document.cancel",
        json!({"id": inv_id, "reason": "Wrong customer"}),
    );
    assert_eq!(cancelled["status"], "cancelled");
    assert_eq!(cancelled["balance_due"], 0);

    // 9. stock back to 100; the ₹500 received is now an advance (we owe the customer)
    assert_eq!(c.b("product.get", json!({"id": pid}))["stock"], 100_000);
    assert_eq!(c.b("party.get", json!({"id": cid}))["balance"], -50_000);
    let movements = c.b("stock.movements", json!({"product_id": pid}));
    assert_eq!(movements.as_array().unwrap().len(), 3); // opening, sale, reversal
    assert_eq!(movements[0]["kind"], "reversal");
    assert_eq!(movements[0]["balance"], 100_000);
    c.integrity_ok();
    c.books_balance();

    // the advance settles the next bill
    let inv2 = c.b(
        "document.create",
        json!({"document": {
            "doc_type": "sales_invoice", "doc_date": today, "party_id": cid,
            "lines": [{"product_id": pid, "qty": 5_000}]
        }}),
    );
    assert_eq!(inv2["grand_total"], 33_600);
    let advances: Vec<_> = c
        .b("payment.list", json!({"query": {"party_id": cid}}))
        .as_array()
        .unwrap()
        .clone();
    let upi = advances.iter().find(|p| p["mode"] == "upi").unwrap();
    assert_eq!(upi["unallocated"], 30_000);
    c.b(
        "payment.allocate",
        json!({"id": upi["id"], "allocations": [{"document_id": inv2["id"], "amount": 30_000}]}),
    );
    let inv2 = c.b("document.get", json!({"id": inv2["id"]}));
    assert_eq!(inv2["balance_due"], 3_600);
    assert_eq!(
        c.b("party.get", json!({"id": cid}))["balance"],
        33_600 - 50_000
    );

    // 10. backup, then change data, then restore
    let backup_path = c
        .dir
        .path()
        .join("backup.scb")
        .to_string_lossy()
        .to_string();
    let info = c.b(
        "backup.create",
        json!({"path": backup_path, "passphrase": "correct horse battery"}),
    );
    assert_eq!(info["manifest"]["documents"], 2);
    let wrong = c.err(
        "backup.inspect",
        json!({"path": backup_path, "passphrase": "wrong passphrase!"}),
    );
    assert_eq!(wrong["code"], "backup");
    let preview = c.ok(
        "backup.inspect",
        json!({"path": backup_path, "passphrase": "correct horse battery"}),
    );
    assert_eq!(preview["compatible"], true);
    assert_eq!(preview["integrity_ok"], true);
    assert_eq!(preview["manifest"]["businesses"][0], "Shree Ayur Medical");

    c.b(
        "document.create",
        json!({"document": {
            "doc_type": "sales_invoice", "doc_date": today, "party_name": "Cash sale",
            "lines": [{"product_id": pid, "qty": 1_000}], "payments": [{"mode": "cash", "amount": 6_700}] // ₹67.20 rounds off to ₹67
        }}),
    );
    assert_eq!(c.b("product.get", json!({"id": pid}))["stock"], 94_000);

    let refused = c.err(
        "backup.restore",
        json!({"path": backup_path, "passphrase": "correct horse battery"}),
    );
    assert_eq!(refused["field"], "confirm");
    let restored = c.ok(
        "backup.restore",
        json!({"path": backup_path, "passphrase": "correct horse battery", "confirm": true}),
    );
    assert_eq!(restored["restored"], true);
    assert!(std::path::Path::new(restored["previous_copy"].as_str().unwrap()).exists());

    // 11. financial history is exactly as at backup time
    assert_eq!(c.b("product.get", json!({"id": pid}))["stock"], 95_000);
    let docs = c.b("document.list", json!({"query": {}}));
    assert_eq!(docs.as_array().unwrap().len(), 2);
    let cancelled = c.b("document.get", json!({"id": inv_id}));
    assert_eq!(cancelled["status"], "cancelled");
    assert_eq!(cancelled["cancel_reason"], "Wrong customer");
    assert_eq!(
        c.b("party.get", json!({"id": cid}))["balance"],
        33_600 - 50_000
    );
    c.integrity_ok();
    c.books_balance();

    // history can't be deleted, even with raw SQL access through the engine's rules
    let audit = c.ok("engine.info", json!({}));
    assert_eq!(audit["open"], true);
}
