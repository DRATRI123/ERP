//! Products and services.

use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

use crate::accounting::{code, Posting};
use crate::error::{CoreError, CoreResult};
use crate::inventory::{self, BatchRef, MovementInput};
use crate::masters::business;
use crate::models::money::{amount_for, Bp, Milli, Paise};
use crate::models::{audit, b2i, new_id, now, today};
use crate::taxation::{self, TaxCategory};
use crate::validation as v;

#[derive(Debug, Deserialize, Default, Clone)]
#[serde(default)]
pub struct ProductInput {
    pub kind: Option<String>,
    pub name: String,
    pub sku: Option<String>,
    pub barcode: Option<String>,
    pub hsn_sac: Option<String>,
    pub category: Option<String>,
    pub brand: Option<String>,
    pub description: Option<String>,
    pub unit: Option<String>,
    pub purchase_price: Paise,
    pub selling_price: Paise,
    pub mrp: Paise,
    pub discount_bp: Bp,
    pub gst_rate_bp: Bp,
    pub cess_rate_bp: Bp,
    pub tax_category: Option<TaxCategory>,
    pub price_includes_tax: Option<bool>,
    pub track_stock: Option<bool>,
    /// Only used on create; posted as an 'opening' stock movement.
    pub opening_stock: Milli,
    pub min_stock: Milli,
    pub supplier_id: Option<String>,
    pub image_path: Option<String>,
    pub batch_no: Option<String>,
    pub expiry_date: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct Product {
    pub id: String,
    pub business_id: String,
    pub kind: String,
    pub name: String,
    pub sku: Option<String>,
    pub barcode: Option<String>,
    pub hsn_sac: Option<String>,
    pub category_id: Option<String>,
    pub category: Option<String>,
    pub brand: Option<String>,
    pub description: Option<String>,
    pub unit: String,
    pub purchase_price: Paise,
    pub selling_price: Paise,
    pub mrp: Paise,
    pub discount_bp: Bp,
    pub gst_rate_bp: Bp,
    pub cess_rate_bp: Bp,
    pub tax_category: String,
    pub price_includes_tax: bool,
    pub track_stock: bool,
    pub stock: Milli,
    pub avg_cost: Paise,
    pub min_stock: Milli,
    pub supplier_id: Option<String>,
    pub image_path: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub archived_at: Option<String>,
    pub low_stock: bool,
}

pub const UNITS: [&str; 16] = [
    "PCS", "NOS", "BOX", "PKT", "KG", "GM", "LTR", "ML", "MTR", "CM", "DOZ", "SET", "PAIR",
    "STRIP", "BTL", "HRS",
];

const COLUMNS: &str = "p.id, p.business_id, p.kind, p.name, p.sku, p.barcode, p.hsn_sac, p.category_id, c.name, p.brand,
    p.description, p.unit, p.purchase_price, p.selling_price, p.mrp, p.discount_bp, p.gst_rate_bp, p.cess_rate_bp,
    p.tax_category, p.price_includes_tax, p.track_stock, p.stock_milli, p.avg_cost, p.min_stock_milli, p.supplier_id,
    p.image_path, p.created_at, p.updated_at, p.archived_at";

fn from_row(r: &Row) -> rusqlite::Result<Product> {
    let track: bool = r.get(20)?;
    let stock: Milli = r.get(21)?;
    let min: Milli = r.get(23)?;
    Ok(Product {
        id: r.get(0)?,
        business_id: r.get(1)?,
        kind: r.get(2)?,
        name: r.get(3)?,
        sku: r.get(4)?,
        barcode: r.get(5)?,
        hsn_sac: r.get(6)?,
        category_id: r.get(7)?,
        category: r.get(8)?,
        brand: r.get(9)?,
        description: r.get(10)?,
        unit: r.get(11)?,
        purchase_price: r.get(12)?,
        selling_price: r.get(13)?,
        mrp: r.get(14)?,
        discount_bp: r.get(15)?,
        gst_rate_bp: r.get(16)?,
        cess_rate_bp: r.get(17)?,
        tax_category: r.get(18)?,
        price_includes_tax: r.get(19)?,
        track_stock: track,
        stock,
        avg_cost: r.get(22)?,
        min_stock: min,
        supplier_id: r.get(24)?,
        image_path: r.get(25)?,
        created_at: r.get(26)?,
        updated_at: r.get(27)?,
        archived_at: r.get(28)?,
        low_stock: track && min > 0 && stock <= min,
    })
}

fn category_id(
    conn: &Connection,
    business_id: &str,
    name: &Option<String>,
) -> CoreResult<Option<String>> {
    let Some(name) = v::opt_text("category", name, 60)? else {
        return Ok(None);
    };
    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM categories WHERE business_id = ?1 AND name = ?2 COLLATE NOCASE",
            params![business_id, name],
            |r| r.get(0),
        )
        .optional()?;
    if let Some(id) = existing {
        return Ok(Some(id));
    }
    let id = new_id();
    conn.execute(
        "INSERT INTO categories (id, business_id, name) VALUES (?1, ?2, ?3)",
        params![id, business_id, name],
    )?;
    Ok(Some(id))
}

struct Clean {
    kind: String,
    name: String,
    sku: Option<String>,
    barcode: Option<String>,
    hsn_sac: Option<String>,
    unit: String,
    tax_category: TaxCategory,
    track_stock: bool,
}

fn clean(conn: &Connection, business_id: &str, input: &ProductInput) -> CoreResult<Clean> {
    let kind = input.kind.clone().unwrap_or_else(|| "goods".into());
    if kind != "goods" && kind != "service" {
        return Err(CoreError::field("kind", "Kind must be goods or service"));
    }
    let name = v::require_text("name", &input.name, 160)?;
    for (field, value) in [
        ("purchase_price", input.purchase_price),
        ("selling_price", input.selling_price),
        ("mrp", input.mrp),
    ] {
        if value < 0 {
            return Err(CoreError::field(field, "Price cannot be negative"));
        }
    }
    if input.mrp > 0 && input.selling_price > input.mrp {
        return Err(CoreError::field(
            "selling_price",
            "Selling price is more than the MRP",
        ));
    }
    if !(0..=10_000).contains(&input.discount_bp) {
        return Err(CoreError::field(
            "discount_bp",
            "Discount must be between 0% and 100%",
        ));
    }
    let rates = business::active_rates(conn, business_id)?;
    taxation::validate_rate(input.gst_rate_bp, &rates)?;
    if input.cess_rate_bp < 0 {
        return Err(CoreError::field("cess_rate_bp", "Cess cannot be negative"));
    }
    let unit = input
        .unit
        .clone()
        .unwrap_or_else(|| {
            if kind == "service" {
                "NOS".into()
            } else {
                "PCS".into()
            }
        })
        .trim()
        .to_uppercase();
    if unit.is_empty() || unit.len() > 10 {
        return Err(CoreError::field("unit", "Unit: 1–10 characters"));
    }
    if input.opening_stock < 0 || input.min_stock < 0 {
        return Err(CoreError::field(
            "opening_stock",
            "Stock quantities cannot be negative",
        ));
    }
    if let Some(d) = input.expiry_date.as_deref().filter(|s| !s.is_empty()) {
        v::parse_date("expiry_date", d)?;
    }
    let track_stock = kind == "goods" && input.track_stock.unwrap_or(true);
    Ok(Clean {
        kind,
        name,
        sku: v::opt_text("sku", &input.sku, 60)?,
        barcode: v::opt_text("barcode", &input.barcode, 64)?,
        hsn_sac: v::opt_with(&input.hsn_sac, v::validate_hsn)?,
        unit,
        tax_category: input.tax_category.unwrap_or_default(),
        track_stock,
    })
}

fn map_unique(e: rusqlite::Error) -> CoreError {
    match e {
        rusqlite::Error::SqliteFailure(f, _)
            if f.code == rusqlite::ErrorCode::ConstraintViolation =>
        {
            CoreError::Conflict("Another product already uses this SKU".into())
        }
        other => other.into(),
    }
}

pub fn create(conn: &Connection, business_id: &str, input: &ProductInput) -> CoreResult<Product> {
    let biz = business::get(conn, business_id)?;
    let c = clean(conn, business_id, input)?;
    if let Some(b) = &c.barcode {
        if find_by_code(conn, business_id, b)?.is_some() {
            return Err(CoreError::Conflict(format!(
                "Barcode {b} is already used by another product"
            )));
        }
    }
    let tx = crate::database::Tx::begin(conn)?;
    let cat = category_id(&tx, business_id, &input.category)?;
    let id = new_id();
    let ts = now();
    tx.execute(
        "INSERT INTO products (id, business_id, kind, name, sku, barcode, hsn_sac, category_id, brand, description, unit,
            purchase_price, selling_price, mrp, discount_bp, gst_rate_bp, cess_rate_bp, tax_category, price_includes_tax,
            track_stock, stock_milli, avg_cost, min_stock_milli, supplier_id, image_path, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,0,0,?21,?22,?23,?24,?24)",
        params![
            id, business_id, c.kind, c.name, c.sku, c.barcode, c.hsn_sac, cat, v::opt_text("brand", &input.brand, 60)?,
            v::opt_text("description", &input.description, 1000)?, c.unit, input.purchase_price, input.selling_price,
            input.mrp, input.discount_bp, input.gst_rate_bp, input.cess_rate_bp, c.tax_category.as_str(),
            b2i(input.price_includes_tax.unwrap_or(biz.prices_include_tax)), b2i(c.track_stock), input.min_stock,
            input.supplier_id, input.image_path, ts,
        ],
    )
    .map_err(map_unique)?;
    if c.track_stock && input.opening_stock > 0 {
        let date = today().to_string();
        inventory::apply(
            &tx,
            MovementInput {
                business_id,
                product_id: &id,
                kind: "opening",
                qty: input.opening_stock,
                unit_cost: input.purchase_price,
                date: &date,
                ref_type: Some("product_opening"),
                ref_id: Some(&id),
                batch: input.batch_no.clone().map(|b| BatchRef {
                    batch_no: b,
                    expiry_date: input.expiry_date.clone(),
                    mrp: input.mrp,
                }),
                note: Some("Opening stock"),
                allow_negative: false,
            },
        )?;
        let value = amount_for(input.purchase_price, input.opening_stock);
        let mut p = Posting::new();
        p.debit(code::INVENTORY, None, value)
            .credit(code::OPENING_EQUITY, None, value);
        p.post(
            &tx,
            business_id,
            &date,
            "product_opening",
            Some(&id),
            &format!("Opening stock — {}", c.name),
        )?;
    }
    audit(&tx, Some(business_id), "product", &id, "create", &c.name)?;
    tx.commit()?;
    get(conn, business_id, &id)
}

/// Edit a product's details. Stock is never edited here: use a stock adjustment.
pub fn update(
    conn: &Connection,
    business_id: &str,
    id: &str,
    input: &ProductInput,
) -> CoreResult<Product> {
    let before = get(conn, business_id, id)?;
    let c = clean(conn, business_id, input)?;
    if let Some(b) = &c.barcode {
        if let Some(other) = find_by_code(conn, business_id, b)? {
            if other.id != id {
                return Err(CoreError::Conflict(format!(
                    "Barcode {b} is already used by {}",
                    other.name
                )));
            }
        }
    }
    if before.kind != c.kind && before.stock != 0 {
        return Err(CoreError::field(
            "kind",
            "Clear the stock before turning goods into a service",
        ));
    }
    let tx = crate::database::Tx::begin(conn)?;
    let cat = category_id(&tx, business_id, &input.category)?;
    tx.execute(
        "UPDATE products SET kind=?3, name=?4, sku=?5, barcode=?6, hsn_sac=?7, category_id=?8, brand=?9, description=?10,
            unit=?11, purchase_price=?12, selling_price=?13, mrp=?14, discount_bp=?15, gst_rate_bp=?16, cess_rate_bp=?17,
            tax_category=?18, price_includes_tax=?19, track_stock=?20, min_stock_milli=?21, supplier_id=?22,
            image_path=?23, updated_at=?24
          WHERE id=?1 AND business_id=?2",
        params![
            id, business_id, c.kind, c.name, c.sku, c.barcode, c.hsn_sac, cat, v::opt_text("brand", &input.brand, 60)?,
            v::opt_text("description", &input.description, 1000)?, c.unit, input.purchase_price, input.selling_price,
            input.mrp, input.discount_bp, input.gst_rate_bp, input.cess_rate_bp, c.tax_category.as_str(),
            b2i(input.price_includes_tax.unwrap_or(before.price_includes_tax)), b2i(c.track_stock || before.stock != 0),
            input.min_stock, input.supplier_id, input.image_path.clone().or(before.image_path), now(),
        ],
    )
    .map_err(map_unique)?;
    let mut changes = Vec::new();
    if before.selling_price != input.selling_price {
        changes.push(format!(
            "price {} → {}",
            before.selling_price, input.selling_price
        ));
    }
    if before.gst_rate_bp != input.gst_rate_bp {
        changes.push(format!(
            "gst {} → {}",
            before.gst_rate_bp, input.gst_rate_bp
        ));
    }
    audit(
        &tx,
        Some(business_id),
        "product",
        id,
        "update",
        &changes.join("; "),
    )?;
    tx.commit()?;
    get(conn, business_id, id)
}

/// Copy a product (without stock) under a new name.
pub fn duplicate(conn: &Connection, business_id: &str, id: &str) -> CoreResult<Product> {
    let p = get(conn, business_id, id)?;
    let input = ProductInput {
        kind: Some(p.kind),
        name: format!("{} (copy)", p.name),
        hsn_sac: p.hsn_sac,
        category: p.category,
        brand: p.brand,
        description: p.description,
        unit: Some(p.unit),
        purchase_price: p.purchase_price,
        selling_price: p.selling_price,
        mrp: p.mrp,
        discount_bp: p.discount_bp,
        gst_rate_bp: p.gst_rate_bp,
        cess_rate_bp: p.cess_rate_bp,
        price_includes_tax: Some(p.price_includes_tax),
        track_stock: Some(p.track_stock),
        min_stock: p.min_stock,
        supplier_id: p.supplier_id,
        ..Default::default()
    };
    create(conn, business_id, &input)
}

pub fn get(conn: &Connection, business_id: &str, id: &str) -> CoreResult<Product> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = ?1 AND p.business_id = ?2"),
        params![id, business_id],
        from_row,
    )
    .optional()?
    .ok_or_else(|| CoreError::NotFound("Product not found".into()))
}

/// Exact barcode or SKU match — used by the barcode scanner.
pub fn find_by_code(
    conn: &Connection,
    business_id: &str,
    code: &str,
) -> CoreResult<Option<Product>> {
    Ok(conn
        .query_row(
            &format!(
                "SELECT {COLUMNS} FROM products p LEFT JOIN categories c ON c.id = p.category_id
                  WHERE p.id IN (SELECT id FROM products WHERE business_id = ?1 AND barcode = ?2
                                 UNION ALL SELECT id FROM products WHERE business_id = ?1 AND sku = ?2)
                    AND p.archived_at IS NULL LIMIT 1"
            ),
            params![business_id, code.trim()],
            from_row,
        )
        .optional()?)
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub struct ProductQuery {
    pub search: Option<String>,
    pub category_id: Option<String>,
    pub kind: Option<String>,
    pub low_stock_only: bool,
    pub include_archived: bool,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

pub fn list(conn: &Connection, business_id: &str, q: &ProductQuery) -> CoreResult<Vec<Product>> {
    let search = q
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{}%", s.replace('%', "")));
    let sql = format!(
        "SELECT {COLUMNS} FROM products p LEFT JOIN categories c ON c.id = p.category_id
          WHERE p.business_id = ?1
            AND (?2 IS NULL OR p.name LIKE ?2 OR p.sku LIKE ?2 OR p.barcode LIKE ?2 OR p.hsn_sac LIKE ?2 OR p.brand LIKE ?2)
            AND (?3 IS NULL OR p.category_id = ?3)
            AND (?4 IS NULL OR p.kind = ?4)
            AND (?5 = 0 OR (p.track_stock = 1 AND p.min_stock_milli > 0 AND p.stock_milli <= p.min_stock_milli))
            AND (?6 = 1 OR p.archived_at IS NULL)
          ORDER BY p.name COLLATE NOCASE LIMIT ?7 OFFSET ?8"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(
        params![
            business_id,
            search,
            q.category_id,
            q.kind,
            b2i(q.low_stock_only),
            b2i(q.include_archived),
            q.limit.unwrap_or(50).clamp(1, 500),
            q.offset.unwrap_or(0).max(0)
        ],
        from_row,
    )?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// "Delete" keeps history: the product is archived and hidden from billing.
pub fn archive(conn: &Connection, business_id: &str, id: &str) -> CoreResult<()> {
    let p = get(conn, business_id, id)?;
    conn.execute(
        "UPDATE products SET archived_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now()],
    )?;
    audit(conn, Some(business_id), "product", id, "archive", &p.name)?;
    Ok(())
}

pub fn restore(conn: &Connection, business_id: &str, id: &str) -> CoreResult<()> {
    let p = get(conn, business_id, id)?;
    conn.execute(
        "UPDATE products SET archived_at = NULL, updated_at = ?2 WHERE id = ?1",
        params![id, now()],
    )?;
    audit(conn, Some(business_id), "product", id, "restore", &p.name)?;
    Ok(())
}

pub fn categories(conn: &Connection, business_id: &str) -> CoreResult<Vec<(String, String, i64)>> {
    let mut stmt = conn.prepare(
        "SELECT c.id, c.name, (SELECT count(*) FROM products p WHERE p.category_id = c.id AND p.archived_at IS NULL)
           FROM categories c WHERE c.business_id = ?1 ORDER BY c.name COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([business_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}
