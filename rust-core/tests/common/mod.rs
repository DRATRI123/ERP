#![allow(dead_code)]

use billing_core::Engine;
use serde_json::{json, Value};

pub const KEY: &str = "4f1c2a9b8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a3928170615243a";

pub struct Ctx {
    pub engine: Engine,
    pub dir: tempfile::TempDir,
    pub biz: String,
}

impl Ctx {
    pub fn db_path(&self) -> String {
        self.dir.path().join("app.db").to_string_lossy().to_string()
    }

    /// Call the engine through the same JSON envelope the app uses; panic on error.
    pub fn ok(&mut self, method: &str, payload: Value) -> Value {
        let out: Value =
            serde_json::from_str(&self.engine.call(method, &payload.to_string())).unwrap();
        assert_eq!(out["ok"], true, "{method} failed: {}", out["error"]);
        out["data"].clone()
    }

    /// Call and expect an error; returns the error object.
    pub fn err(&mut self, method: &str, payload: Value) -> Value {
        let out: Value =
            serde_json::from_str(&self.engine.call(method, &payload.to_string())).unwrap();
        assert_eq!(
            out["ok"], false,
            "{method} should have failed but returned {}",
            out["data"]
        );
        out["error"].clone()
    }

    /// Same as `ok` with business_id merged in.
    pub fn b(&mut self, method: &str, mut payload: Value) -> Value {
        payload["business_id"] = json!(self.biz);
        self.ok(method, payload)
    }

    pub fn b_err(&mut self, method: &str, mut payload: Value) -> Value {
        payload["business_id"] = json!(self.biz);
        self.err(method, payload)
    }

    pub fn integrity_ok(&mut self) {
        let r = self.ok("engine.integrity", json!({}));
        assert_eq!(r["ok"], true, "integrity check failed: {r}");
    }

    /// The books balance: total debits equal total credits.
    pub fn books_balance(&mut self) {
        let tb = self.b("accounting.trial_balance", json!({}));
        let sum: i64 = tb
            .as_array()
            .unwrap()
            .iter()
            .map(|a| a["balance"].as_i64().unwrap())
            .sum();
        assert_eq!(sum, 0, "trial balance does not balance");
    }
}

/// A fresh encrypted database with one GST-registered business in Gujarat.
pub fn setup() -> Ctx {
    let dir = tempfile::tempdir().unwrap();
    let mut engine = Engine::new();
    let path = dir.path().join("app.db").to_string_lossy().to_string();
    let mut ctx = Ctx {
        engine: Engine::new(),
        dir,
        biz: String::new(),
    };
    let out: Value = serde_json::from_str(&engine.call(
        "engine.open",
        &json!({"path": path, "key": KEY}).to_string(),
    ))
    .unwrap();
    assert_eq!(out["ok"], true, "{out}");
    ctx.engine = engine;
    let biz = ctx.ok(
        "business.create",
        json!({"business": {
            "name": "Shree Ayur Medical", "owner_name": "Owner", "state_code": "24", "city": "Ahmedabad",
            "pincode": "380001", "phone": "9876543210", "gstin": gstin("24AAACS1234A1Z"),
            "category": "medical", "invoice_prefix": "SAM", "upi_id": "shop@upi"
        }}),
    );
    ctx.biz = biz["id"].as_str().unwrap().to_string();
    ctx
}

/// Complete a 14-character GSTIN body with its check digit.
pub fn gstin(body: &str) -> String {
    format!(
        "{}{}",
        body,
        billing_core::validation::gstin_check_digit(body).unwrap()
    )
}

pub fn today() -> String {
    chrono::Local::now().date_naive().to_string()
}
