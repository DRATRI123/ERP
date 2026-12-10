//! Money, quantity and rate arithmetic with integers only.
//!
//! * Money is `i64` **paise** (1 rupee = 100 paise).
//! * Quantities are `i64` **milli-units** (1 piece = 1000; 0.250 kg = 250).
//! * Rates and percentages are `i64` **basis points** (18 % = 1800; 2.5 % = 250).
//!
//! Every division rounds half away from zero ("half-up" for positive values), which matches the
//! rounding used by the server ERP (`ROUND_HALF_UP` on `Decimal`). Intermediates use `i128`, so
//! no realistic invoice can overflow.

pub type Paise = i64;
pub type Milli = i64;
pub type Bp = i64;

pub const MILLI: i128 = 1000;
pub const BP_100: i64 = 10_000;

/// `n / d` rounded half away from zero. `d` must be non-zero.
pub fn div_round(n: i128, d: i128) -> i128 {
    assert!(d != 0, "division by zero");
    let (n, d) = if d < 0 { (-n, -d) } else { (n, d) };
    if n >= 0 {
        (n + d / 2) / d
    } else {
        -((-n + d / 2) / d)
    }
}

fn to_i64(v: i128) -> i64 {
    i64::try_from(v).expect("amount out of range")
}

/// Price (paise per unit) × quantity (milli-units), rounded to the paisa.
pub fn amount_for(unit_price: Paise, qty: Milli) -> Paise {
    to_i64(div_round(unit_price as i128 * qty as i128, MILLI))
}

/// `amount × bp / 10000`, rounded to the paisa.
pub fn apply_bp(amount: Paise, bp: Bp) -> Paise {
    to_i64(div_round(amount as i128 * bp as i128, BP_100 as i128))
}

/// `amount × bp / 20000` — half of a rate, used for CGST/SGST splits.
pub fn apply_half_bp(amount: Paise, bp: Bp) -> Paise {
    to_i64(div_round(amount as i128 * bp as i128, 2 * BP_100 as i128))
}

/// Taxable value contained in a tax-inclusive amount: `amount × 10000 / (10000 + bp)`.
pub fn extract_base(inclusive: Paise, combined_bp: Bp) -> Paise {
    to_i64(div_round(
        inclusive as i128 * BP_100 as i128,
        (BP_100 + combined_bp) as i128,
    ))
}

/// Adjustment that rounds `total` to the nearest whole rupee (half-up).
pub fn round_off_to_rupee(total: Paise) -> Paise {
    let rounded = div_round(total as i128, 100) * 100;
    to_i64(rounded) - total
}

/// Weighted-average unit cost after adding `in_qty` at `in_cost` to `qty` at `cost`.
pub fn weighted_average(qty: Milli, cost: Paise, in_qty: Milli, in_cost: Paise) -> Paise {
    let total_qty = qty as i128 + in_qty as i128;
    if total_qty <= 0 {
        return in_cost;
    }
    let value = qty.max(0) as i128 * cost as i128 + in_qty as i128 * in_cost as i128;
    to_i64(div_round(value, total_qty))
}

/// "₹1,23,456.78" — Indian digit grouping.
pub fn format_inr(amount: Paise) -> String {
    let neg = amount < 0;
    let abs = amount.unsigned_abs();
    let rupees = abs / 100;
    let paise = abs % 100;
    let digits = rupees.to_string();
    let grouped = if digits.len() <= 3 {
        digits
    } else {
        let (head, last3) = digits.split_at(digits.len() - 3);
        let mut parts: Vec<String> = Vec::new();
        let mut h = head.to_string();
        while h.len() > 2 {
            let cut = h.len() - 2;
            parts.insert(0, h[cut..].to_string());
            h.truncate(cut);
        }
        if !h.is_empty() {
            parts.insert(0, h);
        }
        format!("{},{}", parts.join(","), last3)
    };
    format!("{}₹{}.{:02}", if neg { "-" } else { "" }, grouped, paise)
}

/// Parse "1234.5" / "1,234.50" into paise. Rejects more than two decimals.
pub fn parse_rupees(text: &str) -> Option<Paise> {
    let t: String = text
        .trim()
        .chars()
        .filter(|c| *c != ',' && *c != '₹')
        .collect();
    if t.is_empty() {
        return None;
    }
    let (neg, t) = match t.strip_prefix('-') {
        Some(rest) => (true, rest.to_string()),
        None => (false, t),
    };
    let mut it = t.splitn(2, '.');
    let whole = it.next()?;
    let frac = it.next().unwrap_or("");
    if whole.is_empty() && frac.is_empty() {
        return None;
    }
    if !whole.chars().all(|c| c.is_ascii_digit()) || !frac.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    if frac.len() > 2 {
        return None;
    }
    let w: i64 = if whole.is_empty() {
        0
    } else {
        whole.parse().ok()?
    };
    let f: i64 = format!("{:0<2}", frac).parse().ok()?;
    let v = w.checked_mul(100)?.checked_add(f)?;
    Some(if neg { -v } else { v })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounding_is_half_away_from_zero() {
        assert_eq!(div_round(5, 10), 1);
        assert_eq!(div_round(4, 10), 0);
        assert_eq!(div_round(-5, 10), -1);
        assert_eq!(div_round(-4, 10), 0);
        assert_eq!(div_round(15, -10), -2);
    }

    #[test]
    fn amounts_from_quantities() {
        assert_eq!(amount_for(10_050, 3000), 30_150); // 3 × ₹100.50
        assert_eq!(amount_for(9_999, 250), 2_500); // 0.25 × ₹99.99 = 24.9975 → 25.00
        assert_eq!(amount_for(333, 1500), 500); // 1.5 × 3.33 = 4.995 → 5.00
    }

    #[test]
    fn basis_points() {
        assert_eq!(apply_bp(10_000, 1800), 1_800);
        assert_eq!(apply_half_bp(10_000, 1800), 900);
        assert_eq!(apply_bp(333, 500), 17); // 16.65 → 17
        assert_eq!(extract_base(11_800, 1800), 10_000);
    }

    #[test]
    fn round_off() {
        assert_eq!(round_off_to_rupee(10_049), -49);
        assert_eq!(round_off_to_rupee(10_050), 50);
        assert_eq!(round_off_to_rupee(10_000), 0);
    }

    #[test]
    fn formatting_and_parsing() {
        assert_eq!(format_inr(12_345_678), "₹1,23,456.78");
        assert_eq!(format_inr(99), "₹0.99");
        assert_eq!(format_inr(-10_000_000), "-₹1,00,000.00");
        assert_eq!(format_inr(12_345_678_900), "₹12,34,56,789.00");
        assert_eq!(parse_rupees("1,234.5"), Some(123_450));
        assert_eq!(parse_rupees("₹10"), Some(1000));
        assert_eq!(parse_rupees(".5"), Some(50));
        assert_eq!(parse_rupees("1.234"), None);
        assert_eq!(parse_rupees("abc"), None);
        assert_eq!(parse_rupees("-2.00"), Some(-200));
    }

    #[test]
    fn weighted_average_cost() {
        assert_eq!(weighted_average(10_000, 1000, 10_000, 2000), 1500);
        assert_eq!(weighted_average(0, 0, 5000, 700), 700);
        assert_eq!(weighted_average(-2000, 500, 1000, 800), 800);
    }
}
