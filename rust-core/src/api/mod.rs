//! The engine and its JSON API. The mobile app calls `Engine::call(method, payload_json)` and
//! gets back `{"ok":true,"data":…}` or `{"ok":false,"error":{"code","message","field"}}`.
//! One method table, one place for every business rule.

use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde::de::DeserializeOwned;
use serde_json::{json, Value};

use crate::accounting::{self, expenses, EXPENSE_CATEGORIES};
use crate::analytics::{self, Period};
use crate::billing::{doctypes, payments, service};
use crate::database::{self, DbKey};
use crate::error::{CoreError, CoreResult};
use crate::masters::{business, parties, products};
use crate::models::money;
use crate::security::{self, backup};
use crate::{import, inventory, taxation, validation};

pub struct Engine {
    conn: Option<Connection>,
    path: Option<PathBuf>,
    key: Option<DbKey>,
}

impl Default for Engine {
    fn default() -> Self {
        Self::new()
    }
}

fn arg<T: DeserializeOwned>(v: &Value, name: &str) -> CoreResult<T> {
    let field = v.get(name).cloned().unwrap_or(Value::Null);
    serde_json::from_value(field).map_err(|e| CoreError::BadRequest(format!("{name}: {e}")))
}

fn opt_arg<T: DeserializeOwned>(v: &Value, name: &str) -> CoreResult<Option<T>> {
    match v.get(name) {
        None | Some(Value::Null) => Ok(None),
        Some(x) => serde_json::from_value(x.clone())
            .map(Some)
            .map_err(|e| CoreError::BadRequest(format!("{name}: {e}"))),
    }
}

fn whole<T: DeserializeOwned>(v: &Value) -> CoreResult<T> {
    serde_json::from_value(v.clone()).map_err(|e| CoreError::BadRequest(e.to_string()))
}

fn to<T: serde::Serialize>(x: T) -> CoreResult<Value> {
    Ok(serde_json::to_value(x)?)
}

fn today_or(v: &Value, name: &str) -> CoreResult<String> {
    Ok(opt_arg::<String>(v, name)?.unwrap_or_else(|| crate::models::today().to_string()))
}

pub const METHODS: &[&str] = &[
    "engine.open",
    "engine.close",
    "engine.info",
    "engine.integrity",
    "meta.constants",
    "settings.get",
    "settings.set",
    "business.create",
    "business.update",
    "business.get",
    "business.list",
    "business.archive",
    "tax_rate.list",
    "tax_rate.upsert",
    "product.create",
    "product.update",
    "product.get",
    "product.list",
    "product.find_by_code",
    "product.archive",
    "product.restore",
    "product.duplicate",
    "category.list",
    "stock.adjust",
    "stock.movements",
    "stock.batches",
    "party.create",
    "party.update",
    "party.get",
    "party.list",
    "party.find_by_phone",
    "party.archive",
    "party.ledger",
    "document.preview",
    "document.create",
    "document.update",
    "document.cancel",
    "document.get",
    "document.list",
    "document.convert",
    "payment.record",
    "payment.allocate",
    "payment.void",
    "payment.get",
    "payment.list",
    "expense.create",
    "expense.void",
    "expense.list",
    "accounting.trial_balance",
    "accounting.ledger",
    "accounting.journal",
    "dashboard.get",
    "report.get",
    "import.products.preview",
    "import.products.commit",
    "import.parties.preview",
    "import.parties.commit",
    "security.status",
    "security.set_pin",
    "security.verify_pin",
    "security.clear_pin",
    "backup.create",
    "backup.inspect",
    "backup.restore",
    "util.validate_gstin",
    "util.amount_in_words",
    "util.format_inr",
    "util.parse_rupees",
    "util.qr_svg",
    "util.upi_link",
];

impl Engine {
    pub fn new() -> Self {
        Engine {
            conn: None,
            path: None,
            key: None,
        }
    }

    fn conn(&self) -> CoreResult<&Connection> {
        self.conn
            .as_ref()
            .ok_or_else(|| CoreError::NotOpen("The database is not open".into()))
    }

    pub fn open(&mut self, path: &Path, key: DbKey) -> CoreResult<Value> {
        self.conn = None;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| CoreError::Internal(e.to_string()))?;
        }
        let conn = database::open(path, &key)?;
        let version = database::user_version(&conn)?;
        self.conn = Some(conn);
        self.path = Some(path.to_path_buf());
        self.key = Some(key);
        Ok(json!({"schema_version": version, "engine_version": env!("CARGO_PKG_VERSION")}))
    }

    pub fn close(&mut self) {
        if let Some(c) = self.conn.take() {
            let _ = c.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
        }
    }

    /// The FFI entry point: never panics, always returns an envelope.
    pub fn call(&mut self, method: &str, payload: &str) -> String {
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let v: Value = if payload.trim().is_empty() {
                Value::Object(Default::default())
            } else {
                serde_json::from_str(payload)?
            };
            self.dispatch(method, &v)
        }));
        let envelope = match result {
            Ok(Ok(data)) => json!({"ok": true, "data": data}),
            Ok(Err(e)) => json!({"ok": false, "error": e.to_payload()}),
            Err(_) => {
                json!({"ok": false, "error": {"code": "internal", "message": "The engine hit an unexpected error; nothing was saved"}})
            }
        };
        envelope.to_string()
    }

    pub fn dispatch(&mut self, method: &str, v: &Value) -> CoreResult<Value> {
        // Methods that do not need an open database.
        match method {
            "engine.open" => {
                let path: String = arg(v, "path")?;
                let key: String = arg(v, "key")?;
                return self.open(Path::new(&path), DbKey::RawHex(key));
            }
            "engine.close" => {
                self.close();
                return Ok(Value::Null);
            }
            "engine.info" => {
                return Ok(json!({
                    "engine_version": env!("CARGO_PKG_VERSION"),
                    "schema_version": database::schema_version(),
                    "open": self.conn.is_some(),
                    "methods": METHODS,
                }))
            }
            "meta.constants" => {
                return Ok(json!({
                    "states": taxation::states::STATES.iter().map(|(c, n)| json!({"code": c, "name": n})).collect::<Vec<_>>(),
                    "units": products::UNITS,
                    "business_categories": business::CATEGORIES,
                    "expense_categories": EXPENSE_CATEGORIES.iter().map(|(k, _, n)| json!({"key": k, "name": n})).collect::<Vec<_>>(),
                    "payment_modes": payments::MODES,
                    "doc_types": doctypes::SPECS,
                    "default_gst_rates_bp": taxation::DEFAULT_GST_RATES_BP,
                    "reports": analytics::REPORTS,
                }))
            }
            "util.validate_gstin" => {
                let g: String = arg(v, "gstin")?;
                return Ok(match validation::validate_gstin(&g) {
                    Ok(g) => {
                        json!({"valid": true, "gstin": g, "state_code": &g[..2], "pan": &g[2..12],
                                    "state_name": taxation::states::state_name(&g[..2])})
                    }
                    Err(e) => json!({"valid": false, "message": e.to_string()}),
                });
            }
            "util.amount_in_words" => {
                return Ok(json!(taxation::words::rupees_in_words(arg(v, "amount")?)))
            }
            "util.format_inr" => return Ok(json!(money::format_inr(arg(v, "amount")?))),
            "util.parse_rupees" => {
                return Ok(json!(money::parse_rupees(&arg::<String>(v, "text")?)))
            }
            "util.qr_svg" => return Ok(json!(crate::models::qr_svg(&arg::<String>(v, "text")?)?)),
            "util.upi_link" => {
                return Ok(json!(crate::models::upi_link(
                    &arg::<String>(v, "upi_id")?,
                    &arg::<String>(v, "payee")?,
                    opt_arg::<i64>(v, "amount")?,
                    opt_arg::<String>(v, "note")?.as_deref(),
                )?))
            }
            "backup.inspect" => {
                let path: String = arg(v, "path")?;
                return to(backup::inspect(
                    Path::new(&path),
                    &arg::<String>(v, "passphrase")?,
                )?);
            }
            "backup.restore" => return self.restore(v),
            _ => {}
        }

        let conn = self.conn()?;
        let biz = || -> CoreResult<String> {
            let b: String = arg(v, "business_id")?;
            business::get(conn, &b)?;
            Ok(b)
        };
        match method {
            "engine.integrity" => to(database::integrity_check(conn)?),
            // App preferences (invoice template, language, theme...). Only keys under "pref."
            // are reachable, so internal settings such as the PIN hash cannot be read or changed.
            "settings.get" => {
                let key = pref_key(v)?;
                match database::get_setting(conn, &key)? {
                    Some(s) => Ok(serde_json::from_str(&s).unwrap_or(Value::Null)),
                    None => Ok(Value::Null),
                }
            }
            "settings.set" => {
                let key = pref_key(v)?;
                let value = v.get("value").cloned().unwrap_or(Value::Null);
                let text = value.to_string();
                if text.len() > 256 * 1024 {
                    return Err(CoreError::field("value", "Setting is too large"));
                }
                database::set_setting(conn, &key, &text)?;
                Ok(Value::Null)
            }

            "business.create" => to(business::create(conn, &arg(v, "business")?)?),
            "business.update" => to(business::update(conn, &biz()?, &arg(v, "business")?)?),
            "business.get" => to(business::get(conn, &biz()?)?),
            "business.list" => to(business::list(conn)?),
            "business.archive" => to(business::archive(conn, &biz()?)?),
            "tax_rate.list" => to(business::tax_rates(conn, &biz()?)?),
            "tax_rate.upsert" => to(business::upsert_tax_rate(conn, &biz()?, &arg(v, "rate")?)?),

            "product.create" => to(products::create(conn, &biz()?, &arg(v, "product")?)?),
            "product.update" => to(products::update(
                conn,
                &biz()?,
                &arg::<String>(v, "id")?,
                &arg(v, "product")?,
            )?),
            "product.get" => to(products::get(conn, &biz()?, &arg::<String>(v, "id")?)?),
            "product.list" => to(products::list(
                conn,
                &biz()?,
                &opt_arg(v, "query")?.unwrap_or_default(),
            )?),
            "product.find_by_code" => to(products::find_by_code(
                conn,
                &biz()?,
                &arg::<String>(v, "code")?,
            )?),
            "product.archive" => to(products::archive(conn, &biz()?, &arg::<String>(v, "id")?)?),
            "product.restore" => to(products::restore(conn, &biz()?, &arg::<String>(v, "id")?)?),
            "product.duplicate" => to(products::duplicate(
                conn,
                &biz()?,
                &arg::<String>(v, "id")?,
            )?),
            "category.list" => to(products::categories(conn, &biz()?)?
                .into_iter()
                .map(|(id, name, n)| json!({"id": id, "name": name, "products": n}))
                .collect::<Vec<_>>()),

            "stock.adjust" => {
                to(json!({"ref_id": inventory::adjust(conn, &biz()?, &arg(v, "adjustment")?)?}))
            }
            "stock.movements" => to(inventory::movements(
                conn,
                &biz()?,
                &arg::<String>(v, "product_id")?,
                opt_arg(v, "limit")?.unwrap_or(200),
            )?),
            "stock.batches" => {
                let b = biz()?;
                let pid: String = arg(v, "product_id")?;
                products::get(conn, &b, &pid)?;
                to(inventory::batches(conn, &pid)?)
            }

            "party.create" => to(parties::create(conn, &biz()?, &arg(v, "party")?)?),
            "party.update" => to(parties::update(
                conn,
                &biz()?,
                &arg::<String>(v, "id")?,
                &arg(v, "party")?,
            )?),
            "party.get" => to(parties::get(conn, &biz()?, &arg::<String>(v, "id")?)?),
            "party.list" => to(parties::list(
                conn,
                &biz()?,
                &opt_arg(v, "query")?.unwrap_or_default(),
            )?),
            "party.find_by_phone" => to(parties::find_by_phone(
                conn,
                &biz()?,
                &arg::<String>(v, "phone")?,
            )?),
            "party.archive" => to(parties::archive(conn, &biz()?, &arg::<String>(v, "id")?)?),
            "party.ledger" | "accounting.ledger" => {
                let b = biz()?;
                let party: Option<String> = opt_arg(v, "party_id")?;
                if let Some(p) = &party {
                    parties::get(conn, &b, p)?;
                }
                let account: Option<String> = opt_arg(v, "account")?;
                let from = opt_arg::<String>(v, "from")?.unwrap_or_else(|| "1900-01-01".into());
                let to_d = today_or(v, "to")?;
                to(accounting::ledger(
                    conn,
                    &b,
                    party.as_deref(),
                    account.as_deref(),
                    &from,
                    &to_d,
                )?)
            }

            "document.preview" => service::preview(conn, &biz()?, &arg(v, "document")?),
            "document.create" => to(service::create(conn, &biz()?, &arg(v, "document")?)?),
            "document.update" => to(service::update(
                conn,
                &biz()?,
                &arg::<String>(v, "id")?,
                &arg(v, "document")?,
            )?),
            "document.cancel" => to(service::cancel(
                conn,
                &biz()?,
                &arg::<String>(v, "id")?,
                &arg::<String>(v, "reason")?,
                &today_or(v, "date")?,
            )?),
            "document.get" => to(service::get(conn, &biz()?, &arg::<String>(v, "id")?)?),
            "document.list" => to(service::list(
                conn,
                &biz()?,
                &opt_arg(v, "query")?.unwrap_or_default(),
            )?),
            "document.convert" => {
                let b = biz()?;
                let input = service::conversion_input(
                    conn,
                    &b,
                    &arg::<String>(v, "id")?,
                    &arg::<String>(v, "to")?,
                    &today_or(v, "date")?,
                )?;
                if opt_arg::<bool>(v, "create")?.unwrap_or(false) {
                    to(service::create(conn, &b, &input)?)
                } else {
                    // Return the prefilled input for the billing screen to edit first.
                    Ok(json!({
                        "doc_type": input.doc_type, "doc_date": input.doc_date, "party_id": input.party_id,
                        "party_name": input.party_name, "place_of_supply": input.place_of_supply,
                        "prices_include_tax": input.prices_include_tax, "lines": input.lines, "charges": input.charges,
                        "notes": input.notes, "terms": input.terms, "reference_id": input.reference_id,
                    }))
                }
            }

            "payment.record" => to(payments::record(
                conn,
                &biz()?,
                &whole(v.get("payment").unwrap_or(&Value::Null))?,
            )?),
            "payment.allocate" => to(payments::allocate(
                conn,
                &biz()?,
                &arg::<String>(v, "id")?,
                &arg::<Vec<payments::Allocation>>(v, "allocations")?,
            )?),
            "payment.void" => to(payments::void(
                conn,
                &biz()?,
                &arg::<String>(v, "id")?,
                &arg::<String>(v, "reason")?,
                &today_or(v, "date")?,
            )?),
            "payment.get" => to(payments::get(conn, &biz()?, &arg::<String>(v, "id")?)?),
            "payment.list" => to(payments::list(
                conn,
                &biz()?,
                &opt_arg(v, "query")?.unwrap_or_default(),
            )?),

            "expense.create" => to(expenses::create(conn, &biz()?, &arg(v, "expense")?)?),
            "expense.void" => to(expenses::void(
                conn,
                &biz()?,
                &arg::<String>(v, "id")?,
                &arg::<String>(v, "reason")?,
                &today_or(v, "date")?,
            )?),
            "expense.list" => to(expenses::list(
                conn,
                &biz()?,
                &opt_arg(v, "query")?.unwrap_or_default(),
            )?),

            "accounting.trial_balance" => to(accounting::trial_balance(
                conn,
                &biz()?,
                opt_arg::<String>(v, "to")?.as_deref(),
            )?),
            "accounting.journal" => {
                let b = biz()?;
                let lines: Vec<accounting::JournalLineInput> = arg(v, "lines")?;
                let date = validation::parse_date("date", &today_or(v, "date")?)?.to_string();
                let narration =
                    validation::require_text("narration", &arg::<String>(v, "narration")?, 300)?;
                let tx = database::Tx::begin(conn)?;
                let id = accounting::manual_journal(&tx, &b, &date, &narration, &lines)?;
                tx.commit()?;
                Ok(json!({"id": id}))
            }

            "dashboard.get" => analytics::dashboard(conn, &biz()?, &whole::<Period>(v)?),
            "report.get" => analytics::report(
                conn,
                &biz()?,
                &arg::<String>(v, "name")?,
                &whole::<Period>(v)?,
            ),

            "import.products.preview" => to(import::preview_products(
                conn,
                &biz()?,
                &arg::<Vec<products::ProductInput>>(v, "rows")?,
            )?),
            "import.products.commit" => to(
                json!({"added": import::commit_products(conn, &biz()?, &arg::<Vec<products::ProductInput>>(v, "rows")?)?}),
            ),
            "import.parties.preview" => to(import::preview_parties(
                conn,
                &biz()?,
                &arg::<Vec<parties::PartyInput>>(v, "rows")?,
            )?),
            "import.parties.commit" => to(
                json!({"added": import::commit_parties(conn, &biz()?, &arg::<Vec<parties::PartyInput>>(v, "rows")?)?}),
            ),

            "security.status" => Ok(json!({
                "pin_set": security::pin_is_set(conn)?,
                "last_backup_at": database::get_setting(conn, "backup.last_at")?,
            })),
            "security.set_pin" => to(security::set_pin(
                conn,
                &arg::<String>(v, "pin")?,
                opt_arg::<String>(v, "current")?.as_deref(),
            )?),
            "security.verify_pin" => to(security::verify_pin(conn, &arg::<String>(v, "pin")?)?),
            "security.clear_pin" => to(security::clear_pin(conn, &arg::<String>(v, "pin")?)?),

            "backup.create" => {
                let dest: String = arg(v, "path")?;
                to(backup::create(
                    conn,
                    Path::new(&dest),
                    &arg::<String>(v, "passphrase")?,
                )?)
            }

            _ => Err(CoreError::BadRequest(format!("Unknown method {method}"))),
        }
    }

    /// Replace the live data with a backup. Requires `confirm: true`. The current database is
    /// first kept as `<db>.before-restore-<time>` so a restore can itself be undone.
    fn restore(&mut self, v: &Value) -> CoreResult<Value> {
        if !opt_arg::<bool>(v, "confirm")?.unwrap_or(false) {
            return Err(CoreError::field(
                "confirm",
                "Restoring replaces all current data; confirm to continue",
            ));
        }
        let (Some(path), Some(key)) = (self.path.clone(), self.key.clone()) else {
            return Err(CoreError::NotOpen(
                "Open the app database before restoring".into(),
            ));
        };
        let backup_path: String = arg(v, "path")?;
        let passphrase: String = arg(v, "passphrase")?;
        let staged = PathBuf::from(format!("{}.restoring", path.display()));
        backup::prepare_restore(Path::new(&backup_path), &passphrase, &staged, &key)?;
        let stamp = chrono::Utc::now().format("%Y%m%d-%H%M%S");
        let safety = PathBuf::from(format!("{}.before-restore-{}", path.display(), stamp));
        self.close();
        let swap = (|| -> std::io::Result<()> {
            std::fs::rename(&path, &safety)?;
            for ext in ["-wal", "-shm"] {
                let _ = std::fs::remove_file(format!("{}{}", path.display(), ext));
            }
            for ext in ["-wal", "-shm"] {
                let _ = std::fs::remove_file(format!("{}{}", staged.display(), ext));
            }
            std::fs::rename(&staged, &path)
        })();
        if let Err(e) = swap {
            if !path.exists() && safety.exists() {
                let _ = std::fs::rename(&safety, &path);
            }
            self.open(&path, key)?;
            return Err(CoreError::Backup(format!(
                "Could not replace the database: {e}"
            )));
        }
        let info = self.open(&path, key)?;
        Ok(json!({"restored": true, "previous_copy": safety.to_string_lossy(), "info": info}))
    }
}

fn pref_key(v: &Value) -> CoreResult<String> {
    let key: String = arg(v, "key")?;
    if !key.starts_with("pref.")
        || key.len() > 100
        || !key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
    {
        return Err(CoreError::field("key", "Only pref.* settings can be used"));
    }
    Ok(key)
}
