//! billing-core: the offline business engine of the mobile billing app.
//!
//! * `models`      — ids, dates, integer money (paise), quantities (milli-units), basis points
//! * `taxation`    — GST engine, states, amount in words
//! * `validation`  — GSTIN/PAN/phone/e-mail/PIN code/HSN checks
//! * `database`    — SQLCipher connection, migrations, integrity check, nestable transactions
//! * `masters`     — businesses, products, customers and suppliers
//! * `billing`     — document types, numbering, totals, document engine, payments
//! * `inventory`   — stock movement ledger, moving average cost, batches
//! * `accounting`  — double-entry postings, ledgers, trial balance, expenses
//! * `analytics`   — dashboard and reports
//! * `security`    — PIN, encrypted backup and restore
//! * `api`         — the JSON method table the app calls
//! * `ffi`         — JNI bindings for Android (feature `jni`)

pub mod accounting;
pub mod analytics;
pub mod api;
pub mod billing;
pub mod database;
pub mod error;
pub mod ffi;
pub mod import;
pub mod inventory;
pub mod masters;
pub mod models;
pub mod security;
pub mod taxation;
pub mod validation;

pub use api::Engine;
pub use error::{CoreError, CoreResult};
