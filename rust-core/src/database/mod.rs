//! Opening the encrypted database, migrations and integrity checks.
//!
//! The Rust core is the **only** owner of the database: the TypeScript app never opens SQLite
//! itself, it calls the engine's API, so every write goes through one connection, one set of
//! business rules and one transaction boundary.

use std::path::Path;

use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::Serialize;

use crate::error::{CoreError, CoreResult};

/// Ordered list of migrations. `PRAGMA user_version` stores how many have been applied.
pub const MIGRATIONS: &[(&str, &str)] = &[
    ("0001_init", include_str!("migrations/0001_init.sql")),
    (
        "0002_document_links",
        include_str!("migrations/0002_document_links.sql"),
    ),
];

pub fn schema_version() -> i64 {
    MIGRATIONS.len() as i64
}

/// The database key. A raw 256-bit key (64 hex characters, generated on the device and kept in
/// the Android Keystore) or a passphrase (used for backups; SQLCipher derives the key with
/// PBKDF2-HMAC-SHA512).
#[derive(Clone)]
pub enum DbKey {
    RawHex(String),
    Passphrase(String),
}

impl DbKey {
    pub fn pragma_value(&self) -> CoreResult<String> {
        match self {
            DbKey::RawHex(h) => {
                if h.len() != 64 || !h.bytes().all(|c| c.is_ascii_hexdigit()) {
                    return Err(CoreError::validation(
                        "Database key must be 64 hex characters",
                    ));
                }
                Ok(format!("\"x'{}'\"", h))
            }
            DbKey::Passphrase(p) => {
                if p.chars().count() < 8 {
                    return Err(CoreError::field(
                        "passphrase",
                        "Use a passphrase of at least 8 characters",
                    ));
                }
                Ok(format!("'{}'", p.replace('\'', "''")))
            }
        }
    }
}

fn apply_key(conn: &Connection, key: &DbKey) -> CoreResult<()> {
    conn.execute_batch(&format!("PRAGMA key = {};", key.pragma_value()?))?;
    // Fails with "file is not a database" when the key is wrong.
    conn.query_row("SELECT count(*) FROM sqlite_master", [], |r| {
        r.get::<_, i64>(0)
    })
    .map_err(|_| {
        CoreError::validation("The database could not be opened: wrong key or damaged file")
    })?;
    Ok(())
}

pub fn configure(conn: &Connection) -> CoreResult<()> {
    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         PRAGMA journal_mode = WAL;
         PRAGMA synchronous = FULL;
         PRAGMA busy_timeout = 5000;
         PRAGMA temp_store = MEMORY;",
    )?;
    Ok(())
}

/// Open (creating if needed) an encrypted database and bring its schema up to date.
pub fn open(path: &Path, key: &DbKey) -> CoreResult<Connection> {
    let conn = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_WRITE
            | OpenFlags::SQLITE_OPEN_CREATE
            | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    apply_key(&conn, key)?;
    configure(&conn)?;
    migrate(&conn)?;
    Ok(conn)
}

/// Open a database read-only without migrating it (backup preview).
pub fn open_readonly(path: &Path, key: &DbKey) -> CoreResult<Connection> {
    let conn = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    apply_key(&conn, key)?;
    Ok(conn)
}

pub fn user_version(conn: &Connection) -> CoreResult<i64> {
    Ok(conn.query_row("PRAGMA user_version", [], |r| r.get(0))?)
}

/// Apply pending migrations, each in its own transaction.
pub fn migrate(conn: &Connection) -> CoreResult<i64> {
    let current = user_version(conn)?;
    let target = schema_version();
    if current > target {
        return Err(CoreError::Conflict(format!(
            "This data was created by a newer version of the app (schema {current}, app supports {target}). Update the app."
        )));
    }
    for (i, (name, sql)) in MIGRATIONS.iter().enumerate().skip(current as usize) {
        let version = i as i64 + 1;
        let tx = conn.unchecked_transaction()?;
        tx.execute_batch(sql)
            .map_err(|e| CoreError::Internal(format!("migration {name} failed: {e}")))?;
        tx.execute_batch(&format!("PRAGMA user_version = {version};"))?;
        tx.commit()?;
    }
    Ok(target)
}

#[derive(Debug, Serialize, Default)]
pub struct IntegrityReport {
    pub ok: bool,
    pub sqlite: String,
    pub foreign_key_violations: i64,
    pub unbalanced_journal_entries: i64,
    pub stock_mismatches: Vec<String>,
    pub document_mismatches: Vec<String>,
}

/// Full integrity check: SQLite page check, foreign keys, double-entry balance, stock ledger vs
/// cached balances and document balances vs payment allocations.
pub fn integrity_check(conn: &Connection) -> CoreResult<IntegrityReport> {
    let sqlite: String = conn.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
    let fk: i64 = {
        let mut stmt = conn.prepare("PRAGMA foreign_key_check")?;
        let mut rows = stmt.query([])?;
        let mut n = 0;
        while rows.next()?.is_some() {
            n += 1;
        }
        n
    };
    let unbalanced: i64 = conn.query_row(
        "SELECT count(*) FROM (SELECT entry_id FROM journal_lines GROUP BY entry_id
                               HAVING sum(debit) <> sum(credit))",
        [],
        |r| r.get(0),
    )?;
    let mut stock_mismatches = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT p.name, p.stock_milli, coalesce(sum(m.qty_milli), 0)
               FROM products p LEFT JOIN stock_movements m ON m.product_id = p.id
              GROUP BY p.id HAVING p.stock_milli <> coalesce(sum(m.qty_milli), 0)",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(format!(
                "{}: cached {} vs ledger {}",
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, i64>(2)?
            ))
        })?;
        for r in rows {
            stock_mismatches.push(r?);
        }
    }
    let mut document_mismatches = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT d.number, d.amount_paid, coalesce((SELECT sum(a.amount) FROM payment_allocations a
                       JOIN payments p ON p.id = a.payment_id
                      WHERE a.document_id = d.id AND p.status = 'active' AND a.released_at IS NULL), 0) AS alloc
               FROM documents d
              WHERE d.amount_paid <> alloc OR d.balance_due <> CASE WHEN d.status = 'cancelled' THEN 0
                                                                  ELSE d.grand_total - d.amount_paid END",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(format!(
                "{}: paid {} vs allocated {}",
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, i64>(2)?
            ))
        })?;
        for r in rows {
            document_mismatches.push(r?);
        }
    }
    let ok = sqlite == "ok"
        && fk == 0
        && unbalanced == 0
        && stock_mismatches.is_empty()
        && document_mismatches.is_empty();
    Ok(IntegrityReport {
        ok,
        sqlite,
        foreign_key_violations: fk,
        unbalanced_journal_entries: unbalanced,
        stock_mismatches,
        document_mismatches,
    })
}

pub fn get_setting(conn: &Connection, key: &str) -> CoreResult<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT value FROM app_settings WHERE key = ?1",
            [key],
            |r| r.get(0),
        )
        .optional()?)
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> CoreResult<()> {
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

/// A nestable transaction built on SAVEPOINT: services can call each other (e.g. import calls
/// product create) and the outermost one decides. Rolls back unless `commit` is called.
pub struct Tx<'a> {
    conn: &'a Connection,
    name: String,
    done: bool,
}

static SAVEPOINT_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

impl<'a> Tx<'a> {
    pub fn begin(conn: &'a Connection) -> CoreResult<Self> {
        let n = SAVEPOINT_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let name = format!("sp_{n}");
        conn.execute_batch(&format!("SAVEPOINT {name};"))?;
        Ok(Tx {
            conn,
            name,
            done: false,
        })
    }

    pub fn commit(mut self) -> CoreResult<()> {
        self.conn
            .execute_batch(&format!("RELEASE {};", self.name))?;
        self.done = true;
        Ok(())
    }
}

impl std::ops::Deref for Tx<'_> {
    type Target = Connection;
    fn deref(&self) -> &Connection {
        self.conn
    }
}

impl Drop for Tx<'_> {
    fn drop(&mut self) {
        if !self.done {
            let _ = self
                .conn
                .execute_batch(&format!("ROLLBACK TO {0}; RELEASE {0};", self.name));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub const KEY: &str = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";

    #[test]
    fn migrates_and_is_encrypted() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.db");
        let conn = open(&path, &DbKey::RawHex(KEY.into())).unwrap();
        assert_eq!(user_version(&conn).unwrap(), schema_version());
        assert!(integrity_check(&conn).unwrap().ok);
        drop(conn);
        // Re-opening is idempotent.
        let conn = open(&path, &DbKey::RawHex(KEY.into())).unwrap();
        assert_eq!(user_version(&conn).unwrap(), schema_version());
        drop(conn);
        // Wrong key fails; plaintext header is absent.
        let wrong = "f".repeat(64);
        assert!(open(&path, &DbKey::RawHex(wrong)).is_err());
        let bytes = std::fs::read(&path).unwrap();
        assert!(!bytes.starts_with(b"SQLite format 3"));
    }

    #[test]
    fn refuses_newer_schema() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.db");
        let conn = open(&path, &DbKey::RawHex(KEY.into())).unwrap();
        conn.execute_batch("PRAGMA user_version = 999;").unwrap();
        assert!(matches!(migrate(&conn), Err(CoreError::Conflict(_))));
    }

    #[test]
    fn failed_migration_rolls_back() {
        let conn = Connection::open_in_memory().unwrap();
        let tx = conn.unchecked_transaction().unwrap();
        tx.execute_batch("CREATE TABLE a (x INTEGER);").unwrap();
        assert!(tx.execute_batch("CREATE TABLE a (x INTEGER);").is_err());
        drop(tx); // rollback
        let n: i64 = conn
            .query_row(
                "SELECT count(*) FROM sqlite_master WHERE name = 'a'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn keys_are_validated() {
        assert!(DbKey::RawHex("abc".into()).pragma_value().is_err());
        assert!(DbKey::Passphrase("short".into()).pragma_value().is_err());
        assert_eq!(
            DbKey::Passphrase("it's long enough".into())
                .pragma_value()
                .unwrap(),
            "'it''s long enough'"
        );
    }
}
