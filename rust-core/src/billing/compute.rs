//! Pure document totals: lines, additional charges, GST breakup and round-off. Used both for the
//! live totals on the billing screen (`document.preview`) and when a document is saved, so what
//! the user sees is exactly what is stored.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::error::{CoreError, CoreResult};
use crate::models::money::{round_off_to_rupee, Bp, Paise};
use crate::taxation::{compute_line, LineInput, LineTax, TaxCategory};

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
pub struct ChargeInput {
    pub label: String,
    /// Amount before tax (or including tax when `price_includes_tax`)
    pub amount: Paise,
    #[serde(default)]
    pub gst_rate_bp: Bp,
    #[serde(default)]
    pub price_includes_tax: bool,
}

#[derive(Debug, Clone, Serialize, Default, PartialEq, Eq)]
pub struct TaxBreakup {
    pub rate_bp: Bp,
    pub taxable: Paise,
    pub cgst: Paise,
    pub sgst: Paise,
    pub igst: Paise,
    pub cess: Paise,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct DocumentTotals {
    pub lines: Vec<LineTax>,
    pub charges: Vec<LineTax>,
    pub gross_total: Paise,
    pub discount_total: Paise,
    /// GST taxable value of items and charges
    pub taxable_total: Paise,
    /// Charges before tax (part of `taxable_total`)
    pub charges_total: Paise,
    pub cgst_total: Paise,
    pub sgst_total: Paise,
    pub igst_total: Paise,
    pub cess_total: Paise,
    pub tax_total: Paise,
    pub round_off: Paise,
    pub grand_total: Paise,
    pub breakup: Vec<TaxBreakup>,
    pub total_qty: i64,
}

pub fn compute(
    lines: &[LineInput],
    charges: &[ChargeInput],
    interstate: bool,
    charge_tax: bool,
    round_off: bool,
) -> CoreResult<DocumentTotals> {
    if lines.is_empty() {
        return Err(CoreError::field("lines", "Add at least one item"));
    }
    if lines.len() > 500 {
        return Err(CoreError::field(
            "lines",
            "A document can have at most 500 lines",
        ));
    }
    let mut t = DocumentTotals::default();
    let mut breakup: BTreeMap<Bp, TaxBreakup> = BTreeMap::new();
    for (i, l) in lines.iter().enumerate() {
        let lt = compute_line(l, interstate, charge_tax).map_err(|e| match e {
            CoreError::Validation { message, field } => CoreError::Validation {
                message: format!("Line {}: {}", i + 1, message),
                field: field.map(|f| format!("lines.{i}.{f}")),
            },
            other => other,
        })?;
        t.total_qty += l.qty;
        let rate = if charge_tax && l.category == TaxCategory::Taxable {
            l.gst_rate_bp
        } else {
            0
        };
        add(&mut t, &mut breakup, &lt, rate);
        t.gross_total += lt.gross;
        t.discount_total += lt.discount;
        t.lines.push(lt);
    }
    for (i, c) in charges.iter().enumerate() {
        if c.label.trim().is_empty() {
            return Err(CoreError::field(
                &format!("charges.{i}.label"),
                "Charge needs a name",
            ));
        }
        if c.amount <= 0 {
            return Err(CoreError::field(
                &format!("charges.{i}.amount"),
                "Charge amount must be more than zero",
            ));
        }
        let input = LineInput {
            qty: 1000,
            unit_price: c.amount,
            gst_rate_bp: c.gst_rate_bp,
            price_includes_tax: c.price_includes_tax,
            ..Default::default()
        };
        let lt = compute_line(&input, interstate, charge_tax)?;
        t.charges_total += lt.taxable;
        add(
            &mut t,
            &mut breakup,
            &lt,
            if charge_tax { c.gst_rate_bp } else { 0 },
        );
        t.charges.push(lt);
    }
    t.tax_total = t.cgst_total + t.sgst_total + t.igst_total + t.cess_total;
    let before_round = t.taxable_total + t.tax_total;
    t.round_off = if round_off {
        round_off_to_rupee(before_round)
    } else {
        0
    };
    t.grand_total = before_round + t.round_off;
    t.breakup = breakup.into_values().collect();
    Ok(t)
}

fn add(t: &mut DocumentTotals, breakup: &mut BTreeMap<Bp, TaxBreakup>, lt: &LineTax, rate: Bp) {
    t.taxable_total += lt.taxable;
    t.cgst_total += lt.cgst;
    t.sgst_total += lt.sgst;
    t.igst_total += lt.igst;
    t.cess_total += lt.cess;
    let b = breakup.entry(rate).or_insert_with(|| TaxBreakup {
        rate_bp: rate,
        ..Default::default()
    });
    b.taxable += lt.taxable;
    b.cgst += lt.cgst;
    b.sgst += lt.sgst;
    b.igst += lt.igst;
    b.cess += lt.cess;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn l(qty: i64, price: Paise, rate: Bp) -> LineInput {
        LineInput {
            qty,
            unit_price: price,
            gst_rate_bp: rate,
            ..Default::default()
        }
    }

    #[test]
    fn invoice_with_mixed_rates_charges_and_round_off() {
        let lines = vec![
            l(2000, 49_950, 1800),
            l(1000, 12_345, 500),
            l(3500, 1_000, 0),
        ];
        let charges = vec![ChargeInput {
            label: "Freight".into(),
            amount: 5_000,
            gst_rate_bp: 1800,
            price_includes_tax: false,
        }];
        let t = compute(&lines, &charges, false, true, true).unwrap();
        // items: 999.00 @18 %, 123.45 @5 %, 35.00 @0 %; freight 50.00 @18 %
        assert_eq!(t.gross_total, 99_900 + 12_345 + 3_500);
        assert_eq!(t.charges_total, 5_000);
        assert_eq!(t.taxable_total, 99_900 + 12_345 + 3_500 + 5_000);
        // 18 %: (999 + 50) → CGST 8991+450 = 9441 ; 5 %: 123.45 → 3.09 each
        assert_eq!(t.cgst_total, 8_991 + 450 + 309);
        assert_eq!(t.cgst_total, t.sgst_total);
        assert_eq!(t.igst_total, 0);
        let before = t.taxable_total + t.tax_total;
        assert_eq!(t.grand_total % 100, 0);
        assert_eq!(t.grand_total - before, t.round_off);
        assert!(t.round_off.abs() <= 50);
        assert_eq!(t.breakup.len(), 3);
        let b18 = t.breakup.iter().find(|b| b.rate_bp == 1800).unwrap();
        assert_eq!(b18.taxable, 104_900);
        assert_eq!(t.total_qty, 6_500);
    }

    #[test]
    fn interstate_uses_igst_only() {
        let t = compute(&[l(1000, 100_000, 1800)], &[], true, true, false).unwrap();
        assert_eq!((t.cgst_total, t.sgst_total, t.igst_total), (0, 0, 18_000));
        assert_eq!(t.grand_total, 118_000);
        assert_eq!(t.round_off, 0);
    }

    #[test]
    fn bill_of_supply_has_no_tax() {
        let t = compute(&[l(1000, 100_000, 1800)], &[], false, false, true).unwrap();
        assert_eq!(t.tax_total, 0);
        assert_eq!(t.grand_total, 100_000);
        assert_eq!(t.breakup[0].rate_bp, 0);
    }

    #[test]
    fn empty_and_bad_lines_are_rejected() {
        assert!(compute(&[], &[], false, true, true).is_err());
        let err = compute(&[l(1000, 100, 0), l(0, 100, 0)], &[], false, true, true).unwrap_err();
        assert!(err.to_string().starts_with("Line 2"));
        let charges = vec![ChargeInput {
            label: "".into(),
            amount: 100,
            ..Default::default()
        }];
        assert!(compute(&[l(1000, 100, 0)], &charges, false, true, true).is_err());
    }

    #[test]
    fn deterministic() {
        let lines: Vec<LineInput> = (1..200)
            .map(|i| {
                l(
                    i * 37,
                    i * 1013,
                    [0, 500, 1200, 1800, 2800][(i % 5) as usize],
                )
            })
            .collect();
        let a = compute(&lines, &[], false, true, true).unwrap();
        let b = compute(&lines, &[], false, true, true).unwrap();
        assert_eq!(a.grand_total, b.grand_total);
        assert_eq!(a.breakup, b.breakup);
        let sum_lines: Paise = a.lines.iter().map(|x| x.total).sum();
        assert_eq!(sum_lines + a.round_off, a.grand_total);
    }
}
