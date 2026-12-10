//! Foreign-function bindings. One process-wide engine behind a mutex: every call is serialised,
//! which makes the engine the single writer to the database.
//!
//! * `jni` (Android): `expo.modules.billingcore.RustBridge.nativeCall(method, payload)`
//! * C ABI (`bc_call` / `bc_free`): for iOS or desktop hosts later; also used by tests.

use std::ffi::{c_char, CStr, CString};
use std::sync::{Mutex, OnceLock};

use crate::api::Engine;

fn engine() -> &'static Mutex<Engine> {
    static ENGINE: OnceLock<Mutex<Engine>> = OnceLock::new();
    ENGINE.get_or_init(|| Mutex::new(Engine::new()))
}

/// Call the shared engine. A poisoned lock (a panic in a previous call) is recovered: the
/// engine catches panics itself and SQLite rolls back the failed transaction.
pub fn call(method: &str, payload: &str) -> String {
    let mut guard = match engine().lock() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    };
    guard.call(method, payload)
}

/// # Safety
/// `method` and `payload` must be valid NUL-terminated UTF-8 strings. The result must be
/// released with `bc_free`.
#[no_mangle]
pub unsafe extern "C" fn bc_call(method: *const c_char, payload: *const c_char) -> *mut c_char {
    let m = if method.is_null() {
        ""
    } else {
        CStr::from_ptr(method).to_str().unwrap_or("")
    };
    let p = if payload.is_null() {
        ""
    } else {
        CStr::from_ptr(payload).to_str().unwrap_or("")
    };
    CString::new(call(m, p)).unwrap_or_default().into_raw()
}

/// # Safety
/// `s` must come from `bc_call` and be freed only once.
#[no_mangle]
pub unsafe extern "C" fn bc_free(s: *mut c_char) {
    if !s.is_null() {
        drop(CString::from_raw(s));
    }
}

#[cfg(feature = "jni")]
mod android {
    use jni::objects::{JClass, JString};
    use jni::sys::jstring;
    use jni::JNIEnv;

    fn to_jstring(env: &mut JNIEnv, s: &str) -> jstring {
        env.new_string(s)
            .map(|j| j.into_raw())
            .unwrap_or(std::ptr::null_mut())
    }

    #[no_mangle]
    pub extern "system" fn Java_expo_modules_billingcore_RustBridge_nativeCall(
        mut env: JNIEnv,
        _class: JClass,
        method: JString,
        payload: JString,
    ) -> jstring {
        let m: String = match env.get_string(&method) {
            Ok(s) => s.into(),
            Err(_) => {
                return to_jstring(
                    &mut env,
                    r#"{"ok":false,"error":{"code":"bad_request","message":"method is not a string"}}"#,
                )
            }
        };
        let p: String = match env.get_string(&payload) {
            Ok(s) => s.into(),
            Err(_) => {
                return to_jstring(
                    &mut env,
                    r#"{"ok":false,"error":{"code":"bad_request","message":"payload is not a string"}}"#,
                )
            }
        };
        let out = super::call(&m, &p);
        to_jstring(&mut env, &out)
    }
}
