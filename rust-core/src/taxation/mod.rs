//! GST calculation — pure functions, no database. A port of the server ERP's
//! `backend/app/modules/gst/tax.py` to integer paise.
//!
//! Rules implemented (see `docs/mobile/tax-assumptions.md` for the legal
//! assumptions that a tax professional should review):
//!
//! * Intra-state supply → CGST + SGST (UTGST in Union Territories without a legislature);
//!   inter-state supply, exports and SEZ → IGST.
//! * Prices may be tax-exclusive (tax added on top) or tax-inclusive (tax extracted). For
//!   inclusive prices the line total always equals the entered amount exactly; the taxable
//!   value absorbs the paisa rounding and CGST and SGST stay equal.
//! * Ad-valorem compensation cess on the same taxable value.
//! * Exempt, nil-rated, non-GST and zero-rated lines carry no tax.
//! * No tax when the seller cannot charge it (unregistered / composition / bill of supply).
//! * Every amount is rounded to paise per line, half-up. Round-off to the rupee is separate.

pub mod states;
pub mod words;

use serde::{Deserialize, Serialize};

use crate::error::{CoreError, CoreResult};
use crate::models::money::{
    amount_for, apply_bp, apply_half_bp, extract_base, Bp, Milli, Paise, BP_100,
};

/// GST rates accepted by default. The list is configuration (the `tax_rates` table), not law:
/// businesses can add rates when notifications change.
pub const DEFAULT_GST_RATES_BP: [Bp; 7] = [0, 25, 300, 500, 1200, 1800, 2800];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum TaxCategory {
    #[default]
    Taxable,
    Exempt,
    NilRated,
    NonGst,
    ZeroRated,
}

impl TaxCategory {
    pub fn as_str(&self) -> &'static str {
        match self {
            TaxCategory::Taxable => "taxable",
            TaxCategory::Exempt => "exempt",
            TaxCategory::NilRated => "nil_rated",
            TaxCategory::NonGst => "non_gst",
            TaxCategory::ZeroRated => "zero_rated",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct LineInput {
    pub qty: Milli,
    pub unit_price: Paise,
    #[serde(default)]
    pub gst_rate_bp: Bp,
    #[serde(default)]
    pub cess_rate_bp: Bp,
    #[serde(default)]
    pub discount_bp: Bp,
    /// Flat discount on the line, in addition to the percentage.
    #[serde(default)]
    pub discount_amount: Paise,
    #[serde(default)]
    pub price_includes_tax: bool,
    #[serde(default)]
    pub category: TaxCategory,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct LineTax {
    /// quantity × unit price, as entered
    pub gross: Paise,
    pub discount: Paise,
    pub taxable: Paise,
    pub cgst: Paise,
    /// SGST or UTGST — the document records which label applies
    pub sgst: Paise,
    pub igst: Paise,
    pub cess: Paise,
    /// taxable value + all tax
    pub total: Paise,
}

impl LineTax {
    pub fn tax(&self) -> Paise {
        self.cgst + self.sgst + self.igst + self.cess
    }
}

pub fn compute_line(line: &LineInput, interstate: bool, charge_tax: bool) -> CoreResult<LineTax> {
    if line.qty <= 0 {
        return Err(CoreError::field("qty", "Quantity must be more than zero"));
    }
    if line.unit_price < 0 {
        return Err(CoreError::field("unit_price", "Price cannot be negative"));
    }
    if !(0..=BP_100).contains(&line.discount_bp) {
        return Err(CoreError::field(
            "discount_bp",
            "Discount must be between 0% and 100%",
        ));
    }
    if line.discount_amount < 0 {
        return Err(CoreError::field(
            "discount_amount",
            "Discount cannot be negative",
        ));
    }
    if line.gst_rate_bp < 0 || line.cess_rate_bp < 0 || line.gst_rate_bp > BP_100 {
        return Err(CoreError::field("gst_rate_bp", "Tax rate is not valid"));
    }

    let gross = amount_for(line.unit_price, line.qty);
    let discount = apply_bp(gross, line.discount_bp) + line.discount_amount;
    if discount > gross {
        return Err(CoreError::field(
            "discount_amount",
            "Discount cannot exceed the line amount",
        ));
    }
    let net = gross - discount;

    let taxed = charge_tax && line.category == TaxCategory::Taxable;
    let gst = if taxed { line.gst_rate_bp } else { 0 };
    let cess_rate = if taxed { line.cess_rate_bp } else { 0 };
    let combined = gst + cess_rate;

    if combined == 0 {
        return Ok(LineTax {
            gross,
            discount,
            taxable: net,
            total: net,
            ..Default::default()
        });
    }

    let base = if line.price_includes_tax {
        extract_base(net, combined)
    } else {
        net
    };
    let (cgst, sgst, igst) = if interstate {
        (0, 0, apply_bp(base, gst))
    } else {
        let half = apply_half_bp(base, gst);
        (half, half, 0)
    };
    let cess = apply_bp(base, cess_rate);
    let tax = cgst + sgst + igst + cess;
    let (taxable, total) = if line.price_includes_tax {
        (net - tax, net)
    } else {
        (net, net + tax)
    };
    Ok(LineTax {
        gross,
        discount,
        taxable,
        cgst,
        sgst,
        igst,
        cess,
        total,
    })
}

/// Exports and supplies to SEZ are always inter-state. Without both states known the supply
/// is treated as intra-state (the seller's own state).
pub fn is_interstate(
    seller_state: Option<&str>,
    place_of_supply: Option<&str>,
    export_or_sez: bool,
) -> bool {
    if export_or_sez {
        return true;
    }
    match (seller_state, place_of_supply) {
        (Some(s), Some(p)) if !s.is_empty() && !p.is_empty() => s != p,
        _ => false,
    }
}

/// Validate a GST rate against the configured list.
pub fn validate_rate(rate_bp: Bp, allowed: &[Bp]) -> CoreResult<()> {
    if allowed.contains(&rate_bp) {
        Ok(())
    } else {
        Err(CoreError::field(
            "gst_rate_bp",
            format!(
                "GST rate {}% is not in this business's tax rate list",
                rate_bp as f64 / 100.0
            ),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(qty: Milli, price: Paise, rate: Bp) -> LineInput {
        LineInput {
            qty,
            unit_price: price,
            gst_rate_bp: rate,
            ..Default::default()
        }
    }

    #[test]
    fn exclusive_intra_state() {
        let t = compute_line(&line(2000, 50_000, 1800), false, true).unwrap();
        assert_eq!(t.gross, 100_000);
        assert_eq!(t.taxable, 100_000);
        assert_eq!((t.cgst, t.sgst, t.igst), (9_000, 9_000, 0));
        assert_eq!(t.total, 118_000);
    }

    #[test]
    fn exclusive_inter_state() {
        let t = compute_line(&line(1000, 100_000, 1200), true, true).unwrap();
        assert_eq!((t.cgst, t.sgst, t.igst), (0, 0, 12_000));
        assert_eq!(t.total, 112_000);
    }

    #[test]
    fn inclusive_total_is_exactly_what_was_quoted() {
        // ₹100 inclusive of 18 %: base 84.75 → CGST 7.63 + SGST 7.63, taxable absorbs rounding
        let l = LineInput {
            price_includes_tax: true,
            ..line(1000, 10_000, 1800)
        };
        let t = compute_line(&l, false, true).unwrap();
        assert_eq!(t.total, 10_000);
        assert_eq!(t.cgst, t.sgst);
        assert_eq!(t.taxable + t.tax(), 10_000);
        assert_eq!(t.cgst, 763);
        assert_eq!(t.taxable, 8_474);
    }

    #[test]
    fn inclusive_for_many_prices_always_balances() {
        for price in 1..3000 {
            for rate in DEFAULT_GST_RATES_BP {
                let l = LineInput {
                    price_includes_tax: true,
                    ..line(1000, price, rate)
                };
                let t = compute_line(&l, false, true).unwrap();
                assert_eq!(t.total, price);
                assert_eq!(t.cgst, t.sgst);
                assert_eq!(t.taxable + t.tax(), t.total);
            }
        }
    }

    #[test]
    fn discounts() {
        let l = LineInput {
            discount_bp: 1000,
            discount_amount: 500,
            ..line(1000, 10_000, 500)
        };
        let t = compute_line(&l, false, true).unwrap();
        assert_eq!(t.discount, 1_500);
        assert_eq!(t.taxable, 8_500);
        assert_eq!(t.cgst, 213); // 8500 × 2.5 % = 212.5 → 213
        assert_eq!(t.total, 8_500 + 426);
    }

    #[test]
    fn discount_cannot_exceed_amount() {
        let l = LineInput {
            discount_amount: 20_000,
            ..line(1000, 10_000, 500)
        };
        assert!(compute_line(&l, false, true).is_err());
        let l = LineInput {
            discount_bp: 10_001,
            ..line(1000, 10_000, 500)
        };
        assert!(compute_line(&l, false, true).is_err());
    }

    #[test]
    fn no_tax_when_seller_cannot_charge_or_exempt() {
        let t = compute_line(&line(1000, 10_000, 1800), false, false).unwrap();
        assert_eq!(t.tax(), 0);
        assert_eq!(t.total, 10_000);
        let l = LineInput {
            category: TaxCategory::Exempt,
            ..line(1000, 10_000, 1800)
        };
        assert_eq!(compute_line(&l, false, true).unwrap().tax(), 0);
    }

    #[test]
    fn cess() {
        let l = LineInput {
            cess_rate_bp: 1200,
            ..line(1000, 100_000, 2800)
        };
        let t = compute_line(&l, true, true).unwrap();
        assert_eq!(t.igst, 28_000);
        assert_eq!(t.cess, 12_000);
        assert_eq!(t.total, 140_000);
    }

    #[test]
    fn fractional_quantities() {
        let t = compute_line(&line(1_250, 8_000, 500), false, true).unwrap(); // 1.25 kg × ₹80
        assert_eq!(t.gross, 10_000);
        assert_eq!(t.cgst, 250);
    }

    #[test]
    fn invalid_inputs() {
        assert!(compute_line(&line(0, 100, 0), false, true).is_err());
        assert!(compute_line(&line(1000, -1, 0), false, true).is_err());
    }

    #[test]
    fn interstate_rules() {
        assert!(!is_interstate(Some("24"), Some("24"), false));
        assert!(is_interstate(Some("24"), Some("27"), false));
        assert!(is_interstate(Some("24"), Some("24"), true));
        assert!(!is_interstate(Some("24"), None, false));
    }
}
