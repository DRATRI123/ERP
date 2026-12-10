//! Encrypted backups.
//!
//! A backup is a complete SQLCipher database encrypted with a key derived from a passphrase
//! the user chooses (SQLCipher: PBKDF2-HMAC-SHA512, 256 000 iterations, AES-256). The
//! passphrase is the recovery mechanism: a backup can be restored on a new phone without the
//! old phone's Keystore. It also stores a small manifest (time, schema version, counts) so a
//! restore can be previewed before anything is replaced.

use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::database::{self, DbKey};
use crate::error::{CoreError, CoreResult};
use crate::models::now;

pub const META_KEY: &str = "backup.manifest";

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Manifest {
    pub created_at: String,
    pub schema_version: i64,
    pub app_version: String,
    pub businesses: Vec<String>,
    pub documents: i64,
    pub products: i64,
    pub parties: i64,
    pub payments: i64,
}

#[derive(Debug, Serialize)]
pub struct BackupInfo {
    pub path: String,
    pub size_bytes: u64,
    pub manifest: Manifest,
}

#[derive(Debug, Serialize)]
pub struct Preview {
    pub path: String,
    pub size_bytes: u64,
    pub manifest: Option<Manifest>,
    pub schema_version: i64,
    pub compatible: bool,
    pub integrity_ok: bool,
    pub problems: Vec<String>,
}

fn manifest(conn: &Connection, schema: &str) -> CoreResult<Manifest> {
    let count = |t: &str| -> CoreResult<i64> {
        Ok(
            conn.query_row(&format!("SELECT count(*) FROM {schema}.{t}"), [], |r| {
                r.get(0)
            })?,
        )
    };
    let mut stmt = conn.prepare(&format!(
        "SELECT name FROM {schema}.businesses WHERE archived_at IS NULL ORDER BY created_at"
    ))?;
    let businesses = stmt
        .query_map([], |r| r.get(0))?
        .collect::<Result<Vec<String>, _>>()?;
    Ok(Manifest {
        created_at: now(),
        schema_version: conn
            .query_row(&format!("PRAGMA {schema}.user_version"), [], |r| r.get(0))?,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        businesses,
        documents: count("documents")?,
        products: count("products")?,
        parties: count("parties")?,
        payments: count("payments")?,
    })
}

fn sibling(path: &Path, suffix: &str) -> PathBuf {
    let mut s = path.as_os_str().to_owned();
    s.push(suffix);
    PathBuf::from(s)
}

/// Write an encrypted copy of the live database to `dest`.
pub fn create(conn: &Connection, dest: &Path, passphrase: &str) -> CoreResult<BackupInfo> {
    let key = DbKey::Passphrase(passphrase.to_string());
    key.pragma_value()?; // validates length
    if dest.exists() {
        return Err(CoreError::Backup(format!(
            "{} already exists",
            dest.display()
        )));
    }
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| CoreError::Backup(e.to_string()))?;
    }
    let tmp = sibling(dest, ".partial");
    let _ = fs::remove_file(&tmp);
    let report = database::integrity_check(conn)?;
    if report.sqlite != "ok" {
        return Err(CoreError::Integrity(format!(
            "The database failed its integrity check ({}); not backing up a damaged copy",
            report.sqlite
        )));
    }
    let version = database::user_version(conn)?;
    let result = (|| -> CoreResult<Manifest> {
        conn.execute(
            "ATTACH DATABASE ?1 AS bk KEY ?2",
            params![tmp.to_string_lossy(), passphrase],
        )?;
        conn.query_row("SELECT sqlcipher_export('bk')", [], |_| Ok(()))?;
        conn.execute_batch(&format!("PRAGMA bk.user_version = {version};"))?;
        let m = manifest(conn, "bk")?;
        conn.execute(
            "INSERT INTO bk.app_settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            params![META_KEY, serde_json::to_string(&m)?],
        )?;
        Ok(m)
    })();
    let _ = conn.execute_batch("DETACH DATABASE bk;");
    let m = match result {
        Ok(m) => m,
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            return Err(e);
        }
    };
    fs::rename(&tmp, dest).map_err(|e| CoreError::Backup(e.to_string()))?;
    let size = fs::metadata(dest).map(|m| m.len()).unwrap_or(0);
    // Verify what was written can be opened with the passphrase.
    let check = database::open_readonly(dest, &key)?;
    let ok: String = check.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
    if ok != "ok" {
        return Err(CoreError::Backup(
            "The backup was written but failed verification".into(),
        ));
    }
    database::set_setting(conn, "backup.last_at", &m.created_at)?;
    Ok(BackupInfo {
        path: dest.to_string_lossy().to_string(),
        size_bytes: size,
        manifest: m,
    })
}

/// Open a backup with its passphrase and report what is in it, without changing anything.
pub fn inspect(path: &Path, passphrase: &str) -> CoreResult<Preview> {
    if !path.exists() {
        return Err(CoreError::Backup("Backup file not found".into()));
    }
    let size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    let conn = database::open_readonly(path, &DbKey::Passphrase(passphrase.to_string())).map_err(
        |_| CoreError::Backup("Wrong passphrase, or this is not a backup from this app".into()),
    )?;
    let schema_version = database::user_version(&conn)?;
    let integrity: String = conn.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
    let manifest: Option<Manifest> = database::get_setting(&conn, META_KEY)
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str(&s).ok());
    let mut problems = Vec::new();
    let compatible = schema_version >= 1 && schema_version <= database::schema_version();
    if !compatible {
        problems.push(format!("Backup schema {schema_version} is not supported by this app version (supports up to {})", database::schema_version()));
    }
    if integrity != "ok" {
        problems.push(format!("Integrity check: {integrity}"));
    }
    if manifest.is_none() {
        problems.push("The backup has no manifest".into());
    }
    Ok(Preview {
        path: path.to_string_lossy().to_string(),
        size_bytes: size,
        manifest,
        schema_version,
        compatible,
        integrity_ok: integrity == "ok",
        problems,
    })
}

/// Re-encrypt a backup with the device key into `target` (which must not exist), migrate it to
/// the current schema and verify it. The live database is not touched.
pub fn prepare_restore(
    backup: &Path,
    passphrase: &str,
    target: &Path,
    device_key: &DbKey,
) -> CoreResult<()> {
    let preview = inspect(backup, passphrase)?;
    if !preview.compatible || !preview.integrity_ok {
        return Err(CoreError::Backup(preview.problems.join("; ")));
    }
    let DbKey::RawHex(hex) = device_key else {
        return Err(CoreError::Internal("device key must be a raw key".into()));
    };
    let work = sibling(target, ".source");
    let _ = fs::remove_file(target);
    let _ = fs::remove_file(&work);
    fs::copy(backup, &work).map_err(|e| CoreError::Backup(e.to_string()))?;
    let result = (|| -> CoreResult<()> {
        let src = Connection::open(&work)?;
        src.execute_batch(&format!(
            "PRAGMA key = {};",
            DbKey::Passphrase(passphrase.to_string()).pragma_value()?
        ))?;
        let version = database::user_version(&src)?;
        src.execute(
            "ATTACH DATABASE ?1 AS nw KEY ?2",
            params![target.to_string_lossy(), format!("x'{hex}'")],
        )?;
        src.query_row("SELECT sqlcipher_export('nw')", [], |_| Ok(()))?;
        src.execute_batch(&format!("PRAGMA nw.user_version = {version};"))?;
        src.execute("DELETE FROM nw.app_settings WHERE key = ?1", [META_KEY])?;
        src.execute_batch("DETACH DATABASE nw;")?;
        drop(src);
        let restored = database::open(target, device_key)?; // migrates to the current schema
        let report = database::integrity_check(&restored)?;
        if !report.ok {
            return Err(CoreError::Integrity(format!(
                "The restored data failed its integrity check: {report:?}"
            )));
        }
        Ok(())
    })();
    let _ = fs::remove_file(&work);
    if result.is_err() {
        let _ = fs::remove_file(target);
    }
    result
}
