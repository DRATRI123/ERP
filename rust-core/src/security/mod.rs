//! App PIN (Argon2id hash with attempt limiting) and encrypted backup / restore.

pub mod backup;

use argon2::password_hash::{
    rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString,
};
use argon2::Argon2;
use rusqlite::Connection;
use serde::Serialize;

use crate::database::{get_setting, set_setting};
use crate::error::{CoreError, CoreResult};

const PIN_KEY: &str = "security.pin_hash";
const FAILS_KEY: &str = "security.pin_failures";
const LOCK_KEY: &str = "security.locked_until";

fn validate_pin(pin: &str) -> CoreResult<()> {
    if !(4..=8).contains(&pin.len()) || !pin.bytes().all(|c| c.is_ascii_digit()) {
        return Err(CoreError::field("pin", "PIN must be 4 to 8 digits"));
    }
    Ok(())
}

pub fn hash_pin(pin: &str) -> CoreResult<String> {
    validate_pin(pin)?;
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(pin.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| CoreError::Internal(e.to_string()))
}

/// Set or change the app PIN. Changing an existing PIN needs the current one.
pub fn set_pin(conn: &Connection, pin: &str, current: Option<&str>) -> CoreResult<()> {
    let h = hash_pin(pin)?;
    if pin_is_set(conn)? {
        let ok = match current {
            Some(c) => verify_pin(conn, c)?.ok,
            None => false,
        };
        if !ok {
            return Err(CoreError::field(
                "current",
                "Enter the current PIN to change it",
            ));
        }
    }
    set_setting(conn, PIN_KEY, &h)?;
    set_setting(conn, FAILS_KEY, "0")?;
    crate::models::audit(conn, None, "security", "pin", "set", "")?;
    Ok(())
}

pub fn clear_pin(conn: &Connection, current: &str) -> CoreResult<()> {
    let r = verify_pin(conn, current)?;
    if !r.ok {
        return Err(CoreError::field("pin", "The current PIN is wrong"));
    }
    conn.execute(
        "DELETE FROM app_settings WHERE key IN (?1, ?2, ?3)",
        [PIN_KEY, FAILS_KEY, LOCK_KEY],
    )?;
    crate::models::audit(conn, None, "security", "pin", "clear", "")?;
    Ok(())
}

#[derive(Debug, Serialize)]
pub struct PinCheck {
    pub ok: bool,
    pub pin_set: bool,
    pub failures: i64,
    pub locked_seconds: i64,
}

/// Verify the PIN. After 5 wrong attempts the PIN is locked for 30 s, doubling each time.
pub fn verify_pin(conn: &Connection, pin: &str) -> CoreResult<PinCheck> {
    let Some(hash) = get_setting(conn, PIN_KEY)? else {
        return Ok(PinCheck {
            ok: true,
            pin_set: false,
            failures: 0,
            locked_seconds: 0,
        });
    };
    let now = chrono::Utc::now().timestamp();
    let locked_until: i64 = get_setting(conn, LOCK_KEY)?
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    let failures: i64 = get_setting(conn, FAILS_KEY)?
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    if locked_until > now {
        return Ok(PinCheck {
            ok: false,
            pin_set: true,
            failures,
            locked_seconds: locked_until - now,
        });
    }
    let parsed = PasswordHash::new(&hash).map_err(|e| CoreError::Internal(e.to_string()))?;
    let ok = Argon2::default()
        .verify_password(pin.as_bytes(), &parsed)
        .is_ok();
    if ok {
        set_setting(conn, FAILS_KEY, "0")?;
        return Ok(PinCheck {
            ok: true,
            pin_set: true,
            failures: 0,
            locked_seconds: 0,
        });
    }
    let failures = failures + 1;
    set_setting(conn, FAILS_KEY, &failures.to_string())?;
    let mut locked_seconds = 0;
    if failures >= 5 {
        locked_seconds = 30i64 << (failures - 5).min(10);
        set_setting(conn, LOCK_KEY, &(now + locked_seconds).to_string())?;
    }
    Ok(PinCheck {
        ok: false,
        pin_set: true,
        failures,
        locked_seconds,
    })
}

pub fn pin_is_set(conn: &Connection) -> CoreResult<bool> {
    Ok(get_setting(conn, PIN_KEY)?.is_some())
}
