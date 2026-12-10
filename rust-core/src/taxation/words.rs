//! Amount in words with the Indian numbering system (thousand, lakh, crore).

use crate::models::money::Paise;

const ONES: [&str; 20] = [
    "",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten",
    "Eleven",
    "Twelve",
    "Thirteen",
    "Fourteen",
    "Fifteen",
    "Sixteen",
    "Seventeen",
    "Eighteen",
    "Nineteen",
];
const TENS: [&str; 10] = [
    "", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety",
];

fn below_hundred(n: u64) -> String {
    if n < 20 {
        return ONES[n as usize].to_string();
    }
    let t = TENS[(n / 10) as usize];
    if n.is_multiple_of(10) {
        t.to_string()
    } else {
        format!("{} {}", t, ONES[(n % 10) as usize])
    }
}

fn below_thousand(n: u64) -> String {
    let (h, rest) = (n / 100, n % 100);
    let mut parts = Vec::new();
    if h > 0 {
        parts.push(format!("{} Hundred", ONES[h as usize]));
    }
    if rest > 0 {
        parts.push(below_hundred(rest));
    }
    parts.join(" ")
}

pub fn integer_in_words(n: u64) -> String {
    if n == 0 {
        return "Zero".into();
    }
    let crore = n / 10_000_000;
    let mut r = n % 10_000_000;
    let lakh = r / 100_000;
    r %= 100_000;
    let thousand = r / 1000;
    r %= 1000;
    let mut parts = Vec::new();
    if crore > 0 {
        parts.push(format!("{} Crore", integer_in_words(crore)));
    }
    if lakh > 0 {
        parts.push(format!("{} Lakh", below_hundred(lakh)));
    }
    if thousand > 0 {
        parts.push(format!("{} Thousand", below_hundred(thousand)));
    }
    if r > 0 {
        parts.push(below_thousand(r));
    }
    parts.join(" ")
}

pub fn rupees_in_words(amount: Paise) -> String {
    let neg = amount < 0;
    let abs = amount.unsigned_abs();
    let (rupees, paise) = (abs / 100, abs % 100);
    let mut text = format!("Rupees {}", integer_in_words(rupees));
    if paise > 0 {
        text.push_str(&format!(" and {} Paise", integer_in_words(paise)));
    }
    format!("{}{} Only", if neg { "Minus " } else { "" }, text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words() {
        assert_eq!(rupees_in_words(0), "Rupees Zero Only");
        assert_eq!(
            rupees_in_words(118_000),
            "Rupees One Thousand One Hundred Eighty Only"
        );
        assert_eq!(
            rupees_in_words(12_345_678_950),
            "Rupees Twelve Crore Thirty Four Lakh Fifty Six Thousand Seven Hundred Eighty Nine and Fifty Paise Only"
        );
        assert_eq!(rupees_in_words(-1_00), "Minus Rupees One Only");
    }
}
