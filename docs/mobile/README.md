# Offline billing app for Android

An offline-first billing, GST and accounting app for small Indian businesses, built from the
rules of the server ERP in this repository (`backend/app/modules/gst`, `billing`). It runs
entirely on the phone: no server, no account, no network needed.

| Part | Where | What it does |
|---|---|---|
| Rust engine | [`rust-core/`](../../rust-core) | Owns the encrypted SQLite database. All money, tax, stock, accounting, reports, validation, backup and PIN logic. |
| JNI bridge | `rust-core/src/ffi`, `mobile/modules/billing-core` | One call: `call(method, json) → json`. |
| App | [`mobile/`](../../mobile) | React Native (Expo SDK 58, Expo Router, TypeScript strict). Screens, PDF/printing, sharing, camera, secure key storage. |

Documents:

- [install.md](install.md) — screenshots, installing the APK on a phone, first-run setup, building from source
- [architecture.md](architecture.md) — layers, decisions and why
- [database.md](database.md) — schema, migrations, invariants
- [api.md](api.md) — every engine method and the error envelope
- [tax-assumptions.md](tax-assumptions.md) — GST rules implemented and what a tax professional should review
- [testing.md](testing.md) — test suites and measured performance
- [deployment.md](deployment.md) — building the APK/AAB, signing, installing
- [backup-restore.md](backup-restore.md) — user guide for backups and moving to a new phone

## Status

What is built and tested, and what is not. Nothing below is marked done if it is a placeholder.

| Area | Status |
|---|---|
| Encrypted database (SQLCipher, 256-bit key in Android Keystore via SecureStore), migrations, WAL, FKs, indexes | Done, tested |
| Multiple businesses, GSTIN/PAN/state validation, invoice numbering formats per financial year | Done, tested |
| Products & services: HSN/SAC, GST, barcode/SKU lookup, categories, units, batches & expiry, opening stock, low-stock alerts, duplicate, archive | Done, tested |
| Customers & suppliers: opening balance, credit limit (with override), ledger, statement PDF/CSV, walk-in customers | Done, tested |
| Billing: tax invoice / bill of supply, estimate, quotation, proforma, delivery challan, credit note (sales return), purchase bill, debit note (purchase return), purchase order (no stock or accounting effect until it becomes a purchase bill; the order lists the bills made from it); conversions; inclusive/exclusive prices; CGST/SGST/UTGST/IGST by place of supply; cess; discounts; charges; round-off; revisions; cancellation | Done, tested |
| No duplicate invoice numbers; idempotent saves (`client_ref`); everything in one transaction | Done, tested |
| Payments: cash/UPI/bank/card/cheque, split, partial, advance, allocation (auto or manual), void, refunds via credit notes | Done, tested. UPI is recorded manually; **there is no payment-gateway verification**. |
| Inventory ledger: every change is a movement; moving weighted-average cost; adjustments with reason; negative stock blocked unless allowed | Done, tested |
| Double-entry accounting for every document, payment, expense, adjustment and opening balance; trial balance; party ledgers | Done, tested (books balance after the E2E scenario and at 100k invoices) |
| Dashboard (revenue vs collections vs profit estimate, receivables/payables, overdue, low stock, 6-month chart, date filters) | Done |
| 22 reports with PDF/CSV export | Done. GST figures are working figures, the profit report is an estimate — both are labelled as such in the app. |
| Invoice PDF: 5 A4 templates + 58/80 mm receipts, logo, accent colour, signature, UPI QR, English/Hindi/Gujarati with embedded Noto fonts | Done, unit-tested HTML; PDF rendering is by the Android print system |
| Print (Android print system), share PDF (WhatsApp/email/Drive via share sheet), WhatsApp text summary | Done |
| Direct Bluetooth ESC/POS thermal printing (58/80 mm, paired printers only): English text in the printer font, Gujarati/Hindi lines drawn by the phone and sent as raster images, UPI QR, cutter, test page | Built; receipt layout unit-tested and the Kotlin compiles in CI. **Not yet tried on a physical printer** — run the test page on yours first. |
| Barcode scanning with the camera; keyboard-mode Bluetooth/USB scanners | Done |
| CSV import (products, customers, suppliers) with column mapping, duplicate/invalid detection and preview | Done, tested |
| App screens in English, Hindi or Gujarati (Settings → App language): tabs, home, billing list, bill editor, bill view, products list, lock screen, settings | Done for those screens; a test checks all three languages are present with matching placeholders and that those screens have no hard-coded English labels. Translations need a native speaker's review. |
| Automatic encrypted backups (daily/weekly, when the app is next opened; passphrase in the Android Keystore; newest 7 kept; copy to a user-picked folder such as Google Drive or SD card) | Done; scheduling, pruning, passphrase handling and folder errors unit-tested. Does not run while the app is closed. |
| PIN lock (Argon2, lockout), fingerprint/face unlock, auto-lock after 60 s in background | Done |
| Encrypted backups with passphrase, verification, preview, typed confirmation, previous data kept on restore; key-loss recovery | Done, tested |
| Light/dark theme, 48 dp touch targets, screen-reader labels | Done |
| Not done | Bluetooth Low Energy-only printers (classic Bluetooth serial printers are supported); reading `.xlsx` directly (save as CSV); Google Drive API upload (use the share sheet); iOS build; e-invoicing/e-way bill (needs government APIs); Hindi/Gujarati for the setup and admin screens (business profile, product and party forms, payments, expenses, reports, backup, import, security, printer, invoice design) and for messages coming from the engine — these are still English. |

The APK and AAB are produced by the `mobile` GitHub Actions workflow (this development
environment has no Android SDK). See [deployment.md](deployment.md).
