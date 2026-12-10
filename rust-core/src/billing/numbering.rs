//! Gap-free, never-duplicated document numbers per business, document type and financial year.
//!
//! The counter row and the document are written in the same transaction, the engine has one
//! writer, and `UNIQUE (business_id, doc_type, number)` backs it up in the database.

use chrono::{Datelike, NaiveDate};
use rusqlite::{params, Connection, OptionalExtension};

use crate::error::{CoreError, CoreResult};

/// Tokens: {prefix} {fy} {yyyy} {yy} {mm} {seq} {seq:N} (N = zero-padded width 1–8).
pub fn validate_format(format: &str) -> CoreResult<()> {
    if !format.contains("{seq") {
        return Err(CoreError::field(
            "number_format",
            "The number format must contain {seq}",
        ));
    }
    if format.len() > 40 {
        return Err(CoreError::field(
            "number_format",
            "The number format is too long",
        ));
    }
    let mut rest = format;
    while let Some(start) = rest.find('{') {
        let end = rest[start..]
            .find('}')
            .ok_or_else(|| CoreError::field("number_format", "Unclosed { in number format"))?;
        let token = &rest[start + 1..start + end];
        let ok = matches!(token, "prefix" | "fy" | "yyyy" | "yy" | "mm" | "seq")
            || token
                .strip_prefix("seq:")
                .and_then(|n| n.parse::<usize>().ok())
                .is_some_and(|n| (1..=8).contains(&n));
        if !ok {
            return Err(CoreError::field(
                "number_format",
                format!("Unknown token {{{token}}}"),
            ));
        }
        rest = &rest[start + end + 1..];
    }
    Ok(())
}

pub fn render(format: &str, prefix: &str, fy: &str, date: NaiveDate, seq: i64) -> String {
    let mut out = format
        .replace("{prefix}", prefix)
        .replace("{fy}", fy)
        .replace("{yyyy}", &format!("{:04}", date.year()))
        .replace("{yy}", &format!("{:02}", date.year() % 100))
        .replace("{mm}", &format!("{:02}", date.month()));
    while let Some(start) = out.find("{seq") {
        let end = start + out[start..].find('}').unwrap_or(4);
        let token = &out[start + 1..end];
        let width = token
            .strip_prefix("seq:")
            .and_then(|n| n.parse::<usize>().ok())
            .unwrap_or(1);
        out.replace_range(start..=end, &format!("{:0width$}", seq, width = width));
    }
    // A format starting with {prefix}/ and an empty prefix should not start with "/".
    out.trim_start_matches(['/', '-']).to_string()
}

/// Reserve the next number. Must run inside the transaction that inserts the document.
pub fn next_number(
    conn: &Connection,
    business_id: &str,
    doc_type: &str,
    fy: &str,
    format: &str,
    prefix: &str,
    date: NaiveDate,
) -> CoreResult<String> {
    let current: Option<i64> = conn
        .query_row(
            "SELECT next_no FROM number_series WHERE business_id = ?1 AND doc_type = ?2 AND fy_label = ?3",
            params![business_id, doc_type, fy],
            |r| r.get(0),
        )
        .optional()?;
    let mut seq = current.unwrap_or(1);
    // Skip numbers already taken (e.g. after the format was changed back).
    let number = loop {
        let candidate = render(format, prefix, fy, date, seq);
        let taken: i64 = conn.query_row(
            "SELECT count(*) FROM documents WHERE business_id = ?1 AND doc_type = ?2 AND number = ?3",
            params![business_id, doc_type, candidate],
            |r| r.get(0),
        )?;
        if taken == 0 {
            break candidate;
        }
        seq += 1;
    };
    conn.execute(
        "INSERT INTO number_series (business_id, doc_type, fy_label, next_no) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (business_id, doc_type, fy_label) DO UPDATE SET next_no = excluded.next_no",
        params![business_id, doc_type, fy, seq + 1],
    )?;
    Ok(number)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats() {
        let d = NaiveDate::from_ymd_opt(2026, 12, 10).unwrap();
        assert_eq!(
            render("{prefix}/{fy}/{seq:4}", "INV", "26-27", d, 7),
            "INV/26-27/0007"
        );
        assert_eq!(render("{prefix}{seq}", "A", "26-27", d, 123), "A123");
        assert_eq!(render("{yyyy}{mm}-{seq:3}", "", "", d, 5), "202612-005");
        assert_eq!(render("{prefix}/{seq}", "", "", d, 5), "5");
        assert!(validate_format("{prefix}/{fy}/{seq:4}").is_ok());
        assert!(validate_format("{prefix}/{fy}").is_err());
        assert!(validate_format("{seq:12}").is_err());
        assert!(validate_format("{bogus}{seq}").is_err());
    }
}
