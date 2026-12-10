//! What each document type does: numbering prefix, stock direction, whether it posts to the
//! books and which way its payments flow.

use serde::Serialize;

use crate::error::{CoreError, CoreResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Side {
    Sales,
    Purchase,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct DocSpec {
    pub code: &'static str,
    pub title: &'static str,
    pub prefix: &'static str,
    pub side: Side,
    /// −1 stock out, +1 stock in, 0 no stock effect
    pub stock: i8,
    /// Posts to the books and counts in reports
    pub posts: bool,
    /// Can carry payments: "in" (we receive) or "out" (we pay)
    pub payment_direction: Option<&'static str>,
    pub party_required: bool,
}

pub const SPECS: [DocSpec; 9] = [
    DocSpec {
        code: "sales_invoice",
        title: "Tax Invoice",
        prefix: "",
        side: Side::Sales,
        stock: -1,
        posts: true,
        payment_direction: Some("in"),
        party_required: false,
    },
    DocSpec {
        code: "credit_note",
        title: "Credit Note (Sales Return)",
        prefix: "CN",
        side: Side::Sales,
        stock: 1,
        posts: true,
        payment_direction: Some("out"),
        party_required: false,
    },
    DocSpec {
        code: "estimate",
        title: "Estimate",
        prefix: "EST",
        side: Side::Sales,
        stock: 0,
        posts: false,
        payment_direction: None,
        party_required: false,
    },
    DocSpec {
        code: "quotation",
        title: "Quotation",
        prefix: "QTN",
        side: Side::Sales,
        stock: 0,
        posts: false,
        payment_direction: None,
        party_required: false,
    },
    DocSpec {
        code: "proforma",
        title: "Proforma Invoice",
        prefix: "PRO",
        side: Side::Sales,
        stock: 0,
        posts: false,
        payment_direction: None,
        party_required: false,
    },
    DocSpec {
        code: "delivery_challan",
        title: "Delivery Challan",
        prefix: "DC",
        side: Side::Sales,
        stock: 0,
        posts: false,
        payment_direction: None,
        party_required: false,
    },
    DocSpec {
        code: "purchase_invoice",
        title: "Purchase Bill",
        prefix: "PUR",
        side: Side::Purchase,
        stock: 1,
        posts: true,
        payment_direction: Some("out"),
        party_required: true,
    },
    DocSpec {
        code: "debit_note",
        title: "Debit Note (Purchase Return)",
        prefix: "DN",
        side: Side::Purchase,
        stock: -1,
        posts: true,
        payment_direction: Some("in"),
        party_required: true,
    },
    DocSpec {
        code: "purchase_order",
        title: "Purchase Order",
        prefix: "PO",
        side: Side::Purchase,
        stock: 0,
        posts: false,
        payment_direction: None,
        party_required: true,
    },
];

pub fn spec(code: &str) -> CoreResult<&'static DocSpec> {
    SPECS
        .iter()
        .find(|s| s.code == code)
        .ok_or_else(|| CoreError::field("doc_type", format!("Unknown document type {code}")))
}

/// Printed title, which depends on whether the seller can charge GST.
pub fn print_title(spec: &DocSpec, charges_gst: bool) -> &'static str {
    match (spec.code, charges_gst) {
        ("sales_invoice", false) => "Bill of Supply",
        _ => spec.title,
    }
}
