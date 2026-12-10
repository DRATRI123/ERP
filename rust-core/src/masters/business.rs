//! Business profiles. Each business has its own books, numbering, tax rates and masters.

use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

use crate::accounting;
use crate::error::{CoreError, CoreResult};
use crate::models::{audit, b2i, new_id, now};
use crate::taxation::DEFAULT_GST_RATES_BP;
use crate::validation as v;

#[derive(Debug, Deserialize, Default, Clone)]
#[serde(default)]
pub struct BusinessInput {
    pub name: String,
    pub owner_name: Option<String>,
    pub logo_path: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub state_code: String,
    pub pincode: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub gstin: Option<String>,
    pub pan: Option<String>,
    pub category: Option<String>,
    pub gst_scheme: Option<String>,
    pub fy_start_month: Option<u32>,
    pub currency: Option<String>,
    pub invoice_prefix: Option<String>,
    pub number_format: Option<String>,
    pub payment_terms_days: Option<i64>,
    pub prices_include_tax: Option<bool>,
    pub round_off: Option<bool>,
    pub allow_negative_stock: Option<bool>,
    pub terms: Option<String>,
    pub upi_id: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct Business {
    pub id: String,
    pub name: String,
    pub owner_name: Option<String>,
    pub logo_path: Option<String>,
    pub address: Option<String>,
    pub city: Option<String>,
    pub state_code: String,
    pub pincode: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub gstin: Option<String>,
    pub pan: Option<String>,
    pub category: String,
    pub gst_scheme: String,
    pub fy_start_month: u32,
    pub currency: String,
    pub invoice_prefix: String,
    pub number_format: String,
    pub payment_terms_days: i64,
    pub prices_include_tax: bool,
    pub round_off: bool,
    pub allow_negative_stock: bool,
    pub terms: Option<String>,
    pub upi_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub archived_at: Option<String>,
}

impl Business {
    /// Can this business charge GST on its sales?
    pub fn charges_gst(&self) -> bool {
        self.gst_scheme == "regular" && self.gstin.is_some()
    }
}

pub const CATEGORIES: [&str; 9] = [
    "retail",
    "wholesale",
    "medical",
    "clinic",
    "services",
    "trader",
    "freelancer",
    "distributor",
    "general",
];

const COLUMNS: &str = "id, name, owner_name, logo_path, address, city, state_code, pincode, phone, email, gstin, pan,
    category, gst_scheme, fy_start_month, currency, invoice_prefix, number_format, payment_terms_days,
    prices_include_tax, round_off, allow_negative_stock, terms, upi_id, created_at, updated_at, archived_at";

fn from_row(r: &Row) -> rusqlite::Result<Business> {
    Ok(Business {
        id: r.get(0)?,
        name: r.get(1)?,
        owner_name: r.get(2)?,
        logo_path: r.get(3)?,
        address: r.get(4)?,
        city: r.get(5)?,
        state_code: r.get(6)?,
        pincode: r.get(7)?,
        phone: r.get(8)?,
        email: r.get(9)?,
        gstin: r.get(10)?,
        pan: r.get(11)?,
        category: r.get(12)?,
        gst_scheme: r.get(13)?,
        fy_start_month: r.get(14)?,
        currency: r.get(15)?,
        invoice_prefix: r.get(16)?,
        number_format: r.get(17)?,
        payment_terms_days: r.get(18)?,
        prices_include_tax: r.get(19)?,
        round_off: r.get(20)?,
        allow_negative_stock: r.get(21)?,
        terms: r.get(22)?,
        upi_id: r.get(23)?,
        created_at: r.get(24)?,
        updated_at: r.get(25)?,
        archived_at: r.get(26)?,
    })
}

struct Clean {
    name: String,
    state_code: String,
    gstin: Option<String>,
    pan: Option<String>,
    phone: Option<String>,
    email: Option<String>,
    pincode: Option<String>,
    category: String,
    gst_scheme: String,
    fy_start_month: u32,
    invoice_prefix: String,
    number_format: String,
}

fn clean(input: &BusinessInput) -> CoreResult<Clean> {
    let name = v::require_text("name", &input.name, 120)?;
    let state_code = v::validate_state(&input.state_code)?;
    let gstin = v::opt_with(&input.gstin, v::validate_gstin)?;
    if let Some(g) = &gstin {
        if g[..2] != state_code {
            return Err(CoreError::field(
                "gstin",
                "GSTIN state code does not match the business state",
            ));
        }
    }
    let pan = v::opt_with(&input.pan, v::validate_pan)?;
    if let (Some(g), Some(p)) = (&gstin, &pan) {
        if &g[2..12] != p {
            return Err(CoreError::field(
                "pan",
                "PAN does not match the PAN inside the GSTIN",
            ));
        }
    }
    let category = input.category.clone().unwrap_or_else(|| "retail".into());
    if !CATEGORIES.contains(&category.as_str()) {
        return Err(CoreError::field("category", "Unknown business category"));
    }
    let gst_scheme = input.gst_scheme.clone().unwrap_or_else(|| {
        if gstin.is_some() {
            "regular".into()
        } else {
            "unregistered".into()
        }
    });
    if !["regular", "composition", "unregistered"].contains(&gst_scheme.as_str()) {
        return Err(CoreError::field(
            "gst_scheme",
            "GST scheme must be regular, composition or unregistered",
        ));
    }
    if gst_scheme != "unregistered" && gstin.is_none() {
        return Err(CoreError::field(
            "gstin",
            "A GST-registered business needs its GSTIN",
        ));
    }
    let fy_start_month = input.fy_start_month.unwrap_or(4);
    if !(1..=12).contains(&fy_start_month) {
        return Err(CoreError::field("fy_start_month", "Month must be 1–12"));
    }
    let invoice_prefix = input
        .invoice_prefix
        .clone()
        .unwrap_or_else(|| "INV".into())
        .trim()
        .to_string();
    if invoice_prefix.len() > 10 || invoice_prefix.contains(char::is_whitespace) {
        return Err(CoreError::field(
            "invoice_prefix",
            "Prefix: up to 10 characters, no spaces",
        ));
    }
    let number_format = input
        .number_format
        .clone()
        .unwrap_or_else(|| "{prefix}/{fy}/{seq:4}".into());
    crate::billing::numbering::validate_format(&number_format)?;
    Ok(Clean {
        name,
        state_code,
        gstin,
        pan,
        phone: v::opt_with(&input.phone, v::validate_phone)?,
        email: v::opt_with(&input.email, v::validate_email)?,
        pincode: v::opt_with(&input.pincode, v::validate_pincode)?,
        category,
        gst_scheme,
        fy_start_month,
        invoice_prefix,
        number_format,
    })
}

pub fn create(conn: &Connection, input: &BusinessInput) -> CoreResult<Business> {
    let c = clean(input)?;
    let id = new_id();
    let ts = now();
    let tx = crate::database::Tx::begin(conn)?;
    tx.execute(
        &format!("INSERT INTO businesses ({COLUMNS}) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22,?23,?24,?25,?25,NULL)"),
        params![
            id, c.name, v::opt_text("owner_name", &input.owner_name, 120)?, input.logo_path,
            v::opt_text("address", &input.address, 400)?, v::opt_text("city", &input.city, 80)?,
            c.state_code, c.pincode, c.phone, c.email, c.gstin, c.pan, c.category, c.gst_scheme,
            c.fy_start_month, input.currency.clone().unwrap_or_else(|| "INR".into()), c.invoice_prefix,
            c.number_format, input.payment_terms_days.unwrap_or(0).clamp(0, 365),
            b2i(input.prices_include_tax.unwrap_or(false)), b2i(input.round_off.unwrap_or(true)),
            b2i(input.allow_negative_stock.unwrap_or(false)), v::opt_text("terms", &input.terms, 2000)?,
            v::opt_text("upi_id", &input.upi_id, 100)?, ts,
        ],
    )?;
    {
        let mut stmt = tx.prepare("INSERT INTO tax_rates (id, business_id, label, rate_bp, cess_bp) VALUES (?1, ?2, ?3, ?4, 0)")?;
        for rate in DEFAULT_GST_RATES_BP {
            stmt.execute(params![
                new_id(),
                id,
                format!("GST {}%", rate as f64 / 100.0),
                rate
            ])?;
        }
    }
    accounting::seed_chart(&tx, &id)?;
    audit(&tx, Some(&id), "business", &id, "create", &c.name)?;
    tx.commit()?;
    get(conn, &id)
}

pub fn update(conn: &Connection, id: &str, input: &BusinessInput) -> CoreResult<Business> {
    let before = get(conn, id)?;
    let c = clean(input)?;
    let n = conn.execute(
        "UPDATE businesses SET name=?2, owner_name=?3, logo_path=?4, address=?5, city=?6, state_code=?7, pincode=?8,
            phone=?9, email=?10, gstin=?11, pan=?12, category=?13, gst_scheme=?14, fy_start_month=?15,
            invoice_prefix=?16, number_format=?17, payment_terms_days=?18, prices_include_tax=?19,
            round_off=?20, allow_negative_stock=?21, terms=?22, upi_id=?23, updated_at=?24
          WHERE id=?1",
        params![
            id, c.name, v::opt_text("owner_name", &input.owner_name, 120)?, input.logo_path.clone().or(before.logo_path),
            v::opt_text("address", &input.address, 400)?, v::opt_text("city", &input.city, 80)?, c.state_code,
            c.pincode, c.phone, c.email, c.gstin, c.pan, c.category, c.gst_scheme, c.fy_start_month,
            c.invoice_prefix, c.number_format, input.payment_terms_days.unwrap_or(before.payment_terms_days).clamp(0, 365),
            b2i(input.prices_include_tax.unwrap_or(before.prices_include_tax)),
            b2i(input.round_off.unwrap_or(before.round_off)),
            b2i(input.allow_negative_stock.unwrap_or(before.allow_negative_stock)),
            v::opt_text("terms", &input.terms, 2000)?, v::opt_text("upi_id", &input.upi_id, 100)?, now(),
        ],
    )?;
    if n == 0 {
        return Err(CoreError::NotFound("Business not found".into()));
    }
    audit(conn, Some(id), "business", id, "update", &c.name)?;
    get(conn, id)
}

pub fn get(conn: &Connection, id: &str) -> CoreResult<Business> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM businesses WHERE id = ?1"),
        [id],
        from_row,
    )
    .optional()?
    .ok_or_else(|| CoreError::NotFound("Business not found".into()))
}

pub fn list(conn: &Connection) -> CoreResult<Vec<Business>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM businesses WHERE archived_at IS NULL ORDER BY created_at"
    ))?;
    let rows = stmt.query_map([], from_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn archive(conn: &Connection, id: &str) -> CoreResult<()> {
    get(conn, id)?;
    conn.execute(
        "UPDATE businesses SET archived_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now()],
    )?;
    audit(conn, Some(id), "business", id, "archive", "")?;
    Ok(())
}

#[derive(Debug, Serialize)]
pub struct TaxRate {
    pub id: String,
    pub label: String,
    pub rate_bp: i64,
    pub cess_bp: i64,
    pub is_active: bool,
}

pub fn tax_rates(conn: &Connection, business_id: &str) -> CoreResult<Vec<TaxRate>> {
    let mut stmt = conn.prepare(
        "SELECT id, label, rate_bp, cess_bp, is_active FROM tax_rates WHERE business_id = ?1 ORDER BY rate_bp, cess_bp",
    )?;
    let rows = stmt.query_map([business_id], |r| {
        Ok(TaxRate {
            id: r.get(0)?,
            label: r.get(1)?,
            rate_bp: r.get(2)?,
            cess_bp: r.get(3)?,
            is_active: r.get(4)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn active_rates(conn: &Connection, business_id: &str) -> CoreResult<Vec<i64>> {
    let mut stmt = conn.prepare(
        "SELECT DISTINCT rate_bp FROM tax_rates WHERE business_id = ?1 AND is_active = 1",
    )?;
    let rows = stmt.query_map([business_id], |r| r.get(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[derive(Debug, Deserialize)]
pub struct TaxRateInput {
    pub label: Option<String>,
    pub rate_bp: i64,
    #[serde(default)]
    pub cess_bp: i64,
    #[serde(default = "yes")]
    pub is_active: bool,
}

fn yes() -> bool {
    true
}

/// Add or (de)activate a tax rate. Tax rates are configuration, so a change in the law needs
/// no app update.
pub fn upsert_tax_rate(
    conn: &Connection,
    business_id: &str,
    input: &TaxRateInput,
) -> CoreResult<()> {
    if !(0..=10_000).contains(&input.rate_bp) || input.cess_bp < 0 {
        return Err(CoreError::field(
            "rate_bp",
            "Rate must be between 0% and 100%",
        ));
    }
    let label = input
        .label
        .clone()
        .unwrap_or_else(|| format!("GST {}%", input.rate_bp as f64 / 100.0));
    conn.execute(
        "INSERT INTO tax_rates (id, business_id, label, rate_bp, cess_bp, is_active) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT (business_id, rate_bp, cess_bp) DO UPDATE SET label = excluded.label, is_active = excluded.is_active",
        params![new_id(), business_id, label, input.rate_bp, input.cess_bp, b2i(input.is_active)],
    )?;
    audit(
        conn,
        Some(business_id),
        "tax_rate",
        &input.rate_bp.to_string(),
        "upsert",
        &label,
    )?;
    Ok(())
}
