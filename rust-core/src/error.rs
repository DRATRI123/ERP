//! One error type for the whole engine. It crosses the FFI boundary as
//! `{"ok":false,"error":{"code":"…","message":"…","field":"…"}}`.

use serde::Serialize;

#[derive(Debug, thiserror::Error)]
pub enum CoreError {
    #[error("{message}")]
    Validation {
        message: String,
        field: Option<String>,
    },
    #[error("{0}")]
    NotFound(String),
    #[error("{0}")]
    Conflict(String),
    #[error("{0}")]
    NotOpen(String),
    #[error("{0}")]
    Backup(String),
    #[error("{0}")]
    Integrity(String),
    #[error("database error: {0}")]
    Database(#[from] rusqlite::Error),
    #[error("invalid request: {0}")]
    BadRequest(String),
    #[error("internal error: {0}")]
    Internal(String),
}

impl CoreError {
    pub fn validation(message: impl Into<String>) -> Self {
        CoreError::Validation {
            message: message.into(),
            field: None,
        }
    }

    pub fn field(field: &str, message: impl Into<String>) -> Self {
        CoreError::Validation {
            message: message.into(),
            field: Some(field.to_string()),
        }
    }

    pub fn code(&self) -> &'static str {
        match self {
            CoreError::Validation { .. } => "validation",
            CoreError::NotFound(_) => "not_found",
            CoreError::Conflict(_) => "conflict",
            CoreError::NotOpen(_) => "not_open",
            CoreError::Backup(_) => "backup",
            CoreError::Integrity(_) => "integrity",
            CoreError::Database(_) => "database",
            CoreError::BadRequest(_) => "bad_request",
            CoreError::Internal(_) => "internal",
        }
    }

    pub fn to_payload(&self) -> ErrorPayload {
        ErrorPayload {
            code: self.code().to_string(),
            message: self.to_string(),
            field: match self {
                CoreError::Validation { field, .. } => field.clone(),
                _ => None,
            },
        }
    }
}

impl From<serde_json::Error> for CoreError {
    fn from(e: serde_json::Error) -> Self {
        CoreError::BadRequest(e.to_string())
    }
}

#[derive(Debug, Serialize, Clone)]
pub struct ErrorPayload {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field: Option<String>,
}

pub type CoreResult<T> = Result<T, CoreError>;
