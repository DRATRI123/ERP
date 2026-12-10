//! Shared types and helpers used by every module.

pub mod money;

use chrono::{Datelike, NaiveDate, SecondsFormat, Utc};
use rusqlite::{params, Connection};

use crate::error::CoreResult;

pub fn new_id() -> String {
    uuid::Uuid::now_v7().to_string()
}

pub fn now() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

pub fn today() -> NaiveDate {
    chrono::Local::now().date_naive()
}

/// Financial-year label such as "25-26" for a date, given the month the year starts in.
pub fn fy_label(date: NaiveDate, start_month: u32) -> String {
    let start_year = if date.month() >= start_month {
        date.year()
    } else {
        date.year() - 1
    };
    if start_month == 1 {
        format!("{}", start_year)
    } else {
        format!("{:02}-{:02}", start_year % 100, (start_year + 1) % 100)
    }
}

/// First and last day of the financial year containing `date`.
pub fn fy_bounds(date: NaiveDate, start_month: u32) -> (NaiveDate, NaiveDate) {
    let start_year = if date.month() >= start_month {
        date.year()
    } else {
        date.year() - 1
    };
    let start = NaiveDate::from_ymd_opt(start_year, start_month, 1).expect("valid date");
    let next = NaiveDate::from_ymd_opt(start_year + 1, start_month, 1).expect("valid date");
    (start, next.pred_opt().expect("valid date"))
}

pub fn audit(
    conn: &Connection,
    business_id: Option<&str>,
    entity: &str,
    entity_id: &str,
    action: &str,
    detail: &str,
) -> CoreResult<()> {
    conn.execute(
        "INSERT INTO audit_log (id, business_id, entity, entity_id, action, detail, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            new_id(),
            business_id,
            entity,
            entity_id,
            action,
            detail,
            now()
        ],
    )?;
    Ok(())
}

pub fn b2i(b: bool) -> i64 {
    i64::from(b)
}

/// QR code as an SVG string (for the UPI payment code printed on invoices).
pub fn qr_svg(text: &str) -> crate::error::CoreResult<String> {
    if text.is_empty() || text.len() > 1000 {
        return Err(crate::error::CoreError::validation(
            "QR text must be 1–1000 characters",
        ));
    }
    let code = qrcode::QrCode::with_error_correction_level(text.as_bytes(), qrcode::EcLevel::M)
        .map_err(|e| crate::error::CoreError::validation(e.to_string()))?;
    Ok(code
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(160, 160)
        .quiet_zone(true)
        .build())
}

fn pct_encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'@' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// `upi://pay` deep link. Payment still has to be confirmed by the shopkeeper: this app does
/// not verify UPI payments (no gateway integration).
pub fn upi_link(
    upi_id: &str,
    payee: &str,
    amount: Option<money::Paise>,
    note: Option<&str>,
) -> crate::error::CoreResult<String> {
    let id = upi_id.trim();
    let valid = id
        .split_once('@')
        .is_some_and(|(a, b)| !a.is_empty() && !b.is_empty() && !b.contains('@'))
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._-@".contains(c));
    if !valid {
        return Err(crate::error::CoreError::field(
            "upi_id",
            "UPI ID looks like name@bank",
        ));
    }
    let mut link = format!(
        "upi://pay?pa={}&pn={}&cu=INR",
        pct_encode(id),
        pct_encode(payee)
    );
    if let Some(a) = amount.filter(|a| *a > 0) {
        link.push_str(&format!("&am={}.{:02}", a / 100, a % 100));
    }
    if let Some(n) = note.filter(|n| !n.is_empty()) {
        link.push_str(&format!("&tn={}", pct_encode(n)));
    }
    Ok(link)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn financial_years() {
        let d = NaiveDate::from_ymd_opt(2026, 3, 31).unwrap();
        assert_eq!(fy_label(d, 4), "25-26");
        let d = NaiveDate::from_ymd_opt(2026, 4, 1).unwrap();
        assert_eq!(fy_label(d, 4), "26-27");
        assert_eq!(fy_label(d, 1), "2026");
        let (s, e) = fy_bounds(NaiveDate::from_ymd_opt(2026, 12, 10).unwrap(), 4);
        assert_eq!(s.to_string(), "2026-04-01");
        assert_eq!(e.to_string(), "2027-03-31");
    }

    #[test]
    fn upi_and_qr() {
        let l = upi_link("shop@okaxis", "Shree Ayur", Some(67_200), Some("INV/1")).unwrap();
        assert_eq!(
            l,
            "upi://pay?pa=shop@okaxis&pn=Shree%20Ayur&cu=INR&am=672.00&tn=INV%2F1"
        );
        assert!(upi_link("not-an-id", "x", None, None).is_err());
        let svg = qr_svg(&l).unwrap();
        assert!(svg.starts_with("<?xml") && svg.contains("<svg"));
    }

    #[test]
    fn ids_are_unique_and_ordered() {
        let a = new_id();
        let b = new_id();
        assert_ne!(a, b);
        assert_eq!(a.len(), 36);
    }
}
