# Architecture

```
┌──────────────────────── Android app (React Native, TypeScript) ───────────────────────┐
│ Expo Router screens  →  services/engine.ts  (typed api.*, EngineError)                 │
│ PDF/print/share (expo-print, expo-sharing) · camera · SecureStore key · file picker    │
└───────────────────────────────┬───────────────────────────────────────────────────────┘
                                │ BillingCore.call(method, jsonPayload)  (async, off the JS thread)
┌───────────────────────────────▼───────────────────────────────────────────────────────┐
│ Kotlin Expo module  →  RustBridge.nativeCall  (JNI)                                    │
└───────────────────────────────┬───────────────────────────────────────────────────────┘
                                │ Java_expo_modules_billingcore_RustBridge_nativeCall
┌───────────────────────────────▼───────────────────────────────────────────────────────┐
│ rust-core (libbilling_core.so)                                                         │
│  ffi → api::Engine (Mutex, catch_unwind) → billing · taxation · inventory · accounting │
│        · analytics · validation · security · import · masters                          │
│  database: rusqlite + SQLCipher, migrations, SAVEPOINT transactions, integrity checks   │
└───────────────────────────────┬───────────────────────────────────────────────────────┘
                                ▼
                files/data/billing.db (encrypted, WAL)   files/backups/*.bcbk (encrypted)
```

## Decisions

### 1. The Rust engine is the only database owner

TypeScript never opens SQLite. Every read and write is an engine call, and every engine call
runs under one `Mutex`, so there is exactly one writer and no way for two layers to disagree
about the rules. Business rules (tax, numbering, stock, postings, credit limits, validation)
exist once, in Rust, with unit tests. The app shows totals from `document.preview`, which runs
the same code as `document.create`.

*Alternative rejected:* an RN SQLite library for reads with Rust for calculations — two code
paths to the same data, and the "no conflicting writes" requirement becomes a convention instead
of a guarantee.

### 2. JSON over one JNI function

The bridge is `call(method: String, payload: String) -> String`. It is easy to test from a
JVM (`rust-core/scripts/jni-smoke.sh` drives the real JNI symbol) and from Rust tests (which
use the same `Engine::call`). The Expo module exposes it as an `AsyncFunction`, so calls run on
a background thread and never block the UI. JSON cost is small next to SQLite work; a 100k
invoice database still answers list pages in ~17 ms.

*Alternatives considered:* UniFFI / JSI bindings — more generated code, more build tooling and
harder to version; not needed for this call volume.

### 3. Integer money

Paise (`i64`), quantities in thousandths (`i64`), rates in basis points. Products of these use
`i128` and round half away from zero, per line, the way the server ERP does. No floating point
anywhere in calculations; TypeScript only formats and parses integers.

### 4. Financial history is append-only

SQLite triggers refuse `DELETE` on documents, lines, payments, allocations, stock movements and
journal entries, and `UPDATE` on journal lines and stock movements. Cancelling or editing a
document writes reversing stock movements and journal entries; edits create a new revision with
the old lines kept. Payment allocations are released (timestamped) rather than deleted. Stock is
never overwritten: the cached balance on `products` always equals the sum of movements, and
`engine.integrity` checks it.

### 5. Keys and encryption

- Database: SQLCipher with a random 256-bit raw key generated on first run (`expo-crypto`) and
  stored with `expo-secure-store` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`, backed by the Android
  Keystore). The key is never written to disk in plain text, logged or sent anywhere.
- If the key is lost (app data cleared, new phone), the app does not silently create an empty
  database over the old one: it offers restore-from-backup or start-fresh, and keeps the
  unreadable file aside in both cases.
- Backups: a separate SQLCipher database encrypted with a passphrase the user chooses (SQLCipher
  PBKDF2-HMAC-SHA512), so a backup can be restored on another phone. Without the passphrase it
  cannot be read.
- PIN: Argon2id hash in the database; 5 wrong tries → 30 s wait, doubling.
- `android:allowBackup` is off: Android cloud backup would copy a database whose key cannot
  leave the phone, which would only give a false sense of safety.

### 6. Transactions

`database::Tx` is a SAVEPOINT guard, so operations nest (an import inside its own transaction
calls product creation, which has its own) and roll back automatically on error or panic.
`synchronous = FULL` with WAL.

### 7. Offline only

The app makes no network requests. WhatsApp and sharing hand data to other apps that the user
chooses. Invoice HTML only accepts `data:` images and the engine's QR SVG, so nothing in a PDF
can reach the network.

## Mobile code layout

```
mobile/
  src/app/           Expo Router routes (thin re-exports of screens)
  src/screens/       Screens (Home, Billing, BillEditor, Document, Products, Product, Parties,
                     Party, Payment(s), Expenses, Reports, Report, Settings, InvoiceSettings,
                     Security, Backup, Import, Scan, Lock, Gate)
  src/components/    Design system (ui.tsx) and pickers/dialogs/charts (pickers.tsx)
  src/services/      engine client, invoice HTML, PDF/print/share, ESC/POS receipts + Bluetooth printer,
                     exports, files, prefs, biometrics
  src/database/      key management (keystore.ts) — the database itself lives in Rust
  src/state/         session (engine start, business selection, lock), scan hand-off
  src/hooks/         useEngineQuery
  src/models/        TypeScript types mirroring the engine's JSON
  src/navigation/    typed routes and report catalogue
  src/i18n/          invoice labels in English, Hindi, Gujarati
  src/theme/         colour, spacing and type tokens (light/dark)
  src/i18n/          screen language (en/hi/gu) with useT(), printed-invoice labels and titles
  src/utilities/     money, dates, CSV — conversion only, no arithmetic on amounts
  modules/billing-core/  Expo module (Kotlin) loading libbilling_core.so
```

## Rust layout

```
rust-core/src/
  api/          Engine: method dispatch, envelope, restore orchestration
  ffi/          C ABI and JNI entry points
  database/     open/configure/migrate, SAVEPOINT Tx, integrity check, migrations/*.sql
  taxation/     GST computation, states, amount in words
  billing/      document types, numbering, compute, service (create/update/cancel/convert), payments
  inventory/    stock movements, batches, adjustments
  accounting/   chart of accounts, postings, ledgers, trial balance, expenses
  analytics/    dashboard and reports
  masters/      businesses, parties, products
  validation/   GSTIN (check digit), PAN, phone, email, PIN code, HSN, dates
  security/     PIN (Argon2), backups
  import.rs     CSV import preview/commit
  models/       money helpers, ids (UUID v7), dates, UPI link and QR
```
