//! Input validation shared by every module: GSTIN (with the official mod-36 check digit), PAN,
//! Indian mobile numbers, e-mail, PIN code, HSN/SAC and dates.

use chrono::NaiveDate;

use crate::error::{CoreError, CoreResult};
use crate::taxation::states;

const CHARSET: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

pub fn gstin_check_digit(first14: &str) -> Option<char> {
    let mut total = 0usize;
    for (i, ch) in first14.bytes().enumerate() {
        let v = CHARSET.iter().position(|c| *c == ch)?;
        let product = v * if i % 2 == 1 { 2 } else { 1 };
        total += product / 36 + product % 36;
    }
    Some(CHARSET[(36 - total % 36) % 36] as char)
}

fn matches_pattern(v: &str, pattern: &str) -> bool {
    // pattern letters: 9 = digit, A = letter, X = digit-or-letter, N = 1-9 or letter, literal otherwise
    if v.len() != pattern.len() {
        return false;
    }
    v.bytes().zip(pattern.bytes()).all(|(c, p)| match p {
        b'9' => c.is_ascii_digit(),
        b'A' => c.is_ascii_uppercase(),
        b'X' => c.is_ascii_digit() || c.is_ascii_uppercase(),
        b'N' => (b'1'..=b'9').contains(&c) || c.is_ascii_uppercase(),
        other => c == other,
    })
}

/// Return the normalised GSTIN or a validation error.
pub fn validate_gstin(value: &str) -> CoreResult<String> {
    let v = value.trim().to_ascii_uppercase();
    if !matches_pattern(&v, "99AAAAA9999ANZX") {
        return Err(CoreError::field(
            "gstin",
            "GSTIN must be 15 characters like 24AAAAA0000A1Z5",
        ));
    }
    if !states::is_valid_state(&v[..2]) {
        return Err(CoreError::field(
            "gstin",
            format!("GSTIN state code {} is not valid", &v[..2]),
        ));
    }
    if gstin_check_digit(&v[..14]) != v.chars().nth(14) {
        return Err(CoreError::field(
            "gstin",
            "GSTIN check digit is wrong — please re-check the number",
        ));
    }
    Ok(v)
}

pub fn validate_pan(value: &str) -> CoreResult<String> {
    let v = value.trim().to_ascii_uppercase();
    if !matches_pattern(&v, "AAAAA9999A") {
        return Err(CoreError::field(
            "pan",
            "PAN must be 10 characters like AAAAA0000A",
        ));
    }
    Ok(v)
}

/// Indian mobile: 10 digits starting 6-9, optionally prefixed with +91 / 91 / 0.
pub fn validate_phone(value: &str) -> CoreResult<String> {
    let digits: String = value.chars().filter(|c| c.is_ascii_digit()).collect();
    let d = if digits.len() == 12 && digits.starts_with("91") {
        &digits[2..]
    } else if digits.len() == 11 && digits.starts_with('0') {
        &digits[1..]
    } else {
        &digits[..]
    };
    if d.len() != 10 || !matches!(d.as_bytes()[0], b'6'..=b'9') {
        return Err(CoreError::field("phone", "Enter a 10-digit mobile number"));
    }
    Ok(d.to_string())
}

pub fn validate_email(value: &str) -> CoreResult<String> {
    let v = value.trim().to_ascii_lowercase();
    let ok = match v.split_once('@') {
        Some((local, domain)) => {
            !local.is_empty()
                && domain.contains('.')
                && !domain.starts_with('.')
                && !domain.ends_with('.')
                && !v.contains(char::is_whitespace)
                && v.matches('@').count() == 1
        }
        None => false,
    };
    if ok {
        Ok(v)
    } else {
        Err(CoreError::field("email", "E-mail address is not valid"))
    }
}

pub fn validate_pincode(value: &str) -> CoreResult<String> {
    let v = value.trim();
    if v.len() == 6 && v.bytes().all(|c| c.is_ascii_digit()) && !v.starts_with('0') {
        Ok(v.to_string())
    } else {
        Err(CoreError::field("pincode", "PIN code must be 6 digits"))
    }
}

/// HSN (goods) is 4, 6 or 8 digits; SAC (services) is 6 digits starting with 99.
pub fn validate_hsn(value: &str) -> CoreResult<String> {
    let v = value.trim();
    if matches!(v.len(), 4 | 6 | 8) && v.bytes().all(|c| c.is_ascii_digit()) {
        Ok(v.to_string())
    } else {
        Err(CoreError::field(
            "hsn_sac",
            "HSN/SAC must be 4, 6 or 8 digits",
        ))
    }
}

pub fn validate_state(value: &str) -> CoreResult<String> {
    let v = format!("{:0>2}", value.trim());
    if states::is_valid_state(&v) {
        Ok(v)
    } else {
        Err(CoreError::field(
            "state_code",
            format!("{} is not a valid GST state code", value),
        ))
    }
}

pub fn parse_date(field: &str, value: &str) -> CoreResult<NaiveDate> {
    NaiveDate::parse_from_str(value.trim(), "%Y-%m-%d")
        .map_err(|_| CoreError::field(field, "Date must be in YYYY-MM-DD format"))
}

pub fn require_text(field: &str, value: &str, max: usize) -> CoreResult<String> {
    let v = value.trim();
    if v.is_empty() {
        return Err(CoreError::field(field, "This field is required"));
    }
    if v.chars().count() > max {
        return Err(CoreError::field(
            field,
            format!("Must be at most {} characters", max),
        ));
    }
    Ok(v.to_string())
}

/// Optional text: trims, turns "" into None and enforces a maximum length.
pub fn opt_text(field: &str, value: &Option<String>, max: usize) -> CoreResult<Option<String>> {
    match value.as_deref().map(str::trim) {
        None | Some("") => Ok(None),
        Some(v) if v.chars().count() > max => Err(CoreError::field(
            field,
            format!("Must be at most {} characters", max),
        )),
        Some(v) => Ok(Some(v.to_string())),
    }
}

/// Apply a validator to an optional value.
pub fn opt_with(
    value: &Option<String>,
    f: impl Fn(&str) -> CoreResult<String>,
) -> CoreResult<Option<String>> {
    match value.as_deref().map(str::trim) {
        None | Some("") => Ok(None),
        Some(v) => f(v).map(Some),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gstin() {
        // A structurally valid GSTIN with the correct check digit.
        let body = "24AAACB1234C1Z";
        let full = format!("{}{}", body, gstin_check_digit(body).unwrap());
        assert_eq!(validate_gstin(&full.to_lowercase()).unwrap(), full);
        let wrong = format!("{}{}", body, if full.ends_with('0') { '1' } else { '0' });
        assert!(validate_gstin(&wrong).is_err());
        assert!(validate_gstin("25AAACB1234C1Z5").is_err()); // state 25 does not exist
        assert!(validate_gstin("24AAACB1234C1X5").is_err()); // 14th char must be Z
        assert!(validate_gstin("123").is_err());
        // Published example from the GST portal documentation.
        assert!(validate_gstin("27AAPFU0939F1ZV").is_ok());
    }

    #[test]
    fn pan_phone_email_pin() {
        assert!(validate_pan("aapfu0939f").is_ok());
        assert!(validate_pan("AAPF0939F").is_err());
        assert_eq!(validate_phone("+91 98765 43210").unwrap(), "9876543210");
        assert_eq!(validate_phone("09876543210").unwrap(), "9876543210");
        assert!(validate_phone("12345").is_err());
        assert!(validate_phone("5876543210").is_err());
        assert!(validate_email("A@b.co").is_ok());
        assert!(validate_email("a@b").is_err());
        assert!(validate_email("a b@c.de").is_err());
        assert!(validate_pincode("380001").is_ok());
        assert!(validate_pincode("012345").is_err());
        assert!(validate_hsn("3004").is_ok());
        assert!(validate_hsn("998311").is_ok());
        assert!(validate_hsn("30A4").is_err());
        assert_eq!(validate_state("7").unwrap(), "07");
    }

    #[test]
    fn text() {
        assert!(require_text("name", "  ", 10).is_err());
        assert_eq!(require_text("name", " Shop ", 10).unwrap(), "Shop");
        assert_eq!(opt_text("n", &Some("  ".into()), 5).unwrap(), None);
        assert!(opt_text("n", &Some("toolongvalue".into()), 5).is_err());
    }
}
