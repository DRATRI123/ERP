# Testing

## Rust engine — `cd rust-core && cargo test --release`

| Suite | Tests | Covers |
|---|---|---|
| unit (`src/**`) | 36 | money rounding, Indian formatting, GST computation (inclusive/exclusive, intra/inter-state, UTGST, cess, categories), amount in words, GSTIN/PAN/phone/HSN validation, numbering tokens, UPI link and QR, migrations |
| `tests/e2e_scenario.rs` | 1 | The 11-step scenario: create business → product → customer → GST invoice → partial payment → second payment → outstanding → stock reduced → cancel → stock and payments restored → backup → change data → restore → history identical; plus idempotent re-submit, raw-delete refusal and balanced books |
| `tests/engine_rules.rs` | 14 | purchases (stock, cost, input tax), purchase orders (no stock or books until billed, linked bills), sales return, editing an invoice (reverse and reapply), place of supply → IGST/UTGST, bill of supply for unregistered sellers, stock and credit limits with rollback, sequential unique numbers, payment void and expenses, every report runs, CSV import preview/commit, PIN lockout and wrong key, bad requests, preference namespace |
| `tests/data_safety_and_scale.rs` | 3 (+1 ignored) | deletes refused at the SQL level, interrupted transactions roll back, a moderate dataset; the full-size run is `cargo test --release --test data_safety_and_scale full_size -- --ignored --nocapture` |

`cargo clippy --all-targets --features jni -- -D warnings` and `cargo fmt --check` are clean.

### JNI bridge — `rust-core/scripts/jni-smoke.sh`

Builds the library with the `jni` feature and calls the real
`Java_expo_modules_billingcore_RustBridge_nativeCall` from a JVM: opens an encrypted database,
creates a business, product and invoice, checks an error envelope and a ₹ UTF-8 round trip.

## App — `cd mobile && npm test`

| Suite | Tests | Covers |
|---|---|---|
| `utilities.test.ts` | 9 | rupee/quantity/rate parsing without floats, Indian grouping, date ranges, CSV parsing, formula-injection guard, column mapping |
| `invoiceHtml.test.ts` | 10 | Hindi/Gujarati title for every engine document title, stored amounts printed, HTML escaping, no network references in any template/paper, IGST vs CGST/SGST, Gujarati/Hindi labels and font embedding only when needed, UPI QR only when due, unsafe image/SVG rejected, cancelled stamp |
| `escpos.test.ts` | 6 | thermal receipt layout fits 32/48 columns, stored amounts, ₹ → Rs., Gujarati/Hindi lines become phone-drawn image segments (with the amount kept alongside), UPI QR only when due, cutter option, exact base64 |
| `autoBackup.test.ts` | 5 | when a backup is due (daily/weekly, clock going backwards), only the newest 7 kept and other files untouched, passphrase read from the secure store and never written to settings, folder copy and its failure reported, missing passphrase reported, turning off forgets it |
| `i18n.test.ts` | 4 | every screen string in English/Hindi/Gujarati with the same placeholders and the right script, placeholder filling, document type names, no hard-coded English labels in the translated screens |
| `engine.test.ts` | 6 | envelope handling, missing engine, error fields, restore always sends `confirm: true`, report column formatting |
| `ui.test.tsx` | 4 | typed confirmation for restore, reason required to cancel, PIN pad, accessibility state |

Also `npx tsc --noEmit` (strict) and `npx expo export --platform android` (bundles the app).

## Measured performance

Measured in this development container (x86-64 Linux, release build, encrypted database) with
`full_size_dataset`. These are measurements on one machine, **not guarantees**; phones are
slower — expect several times these numbers on a mid-range Android device.

| Operation | Result |
|---|---|
| Import 10,000 products (one transaction, with preview checks) | 3.2 s |
| Import 50,000 customers | 4.2 s |
| Create 100,000 GST invoices, one at a time, each its own transaction with stock and postings | 336 s (3.4 ms each) |
| Product search at 10k products | 11 ms |
| Invoice list page (offset 50,000) | 17 ms |
| Report (sales by product) over 100k invoices | 524 ms |
| Dashboard over a period containing all 100k invoices | 1.26 s |
| Dashboard, 1,000 invoices | 44 ms |
| `engine.integrity` after the run | passes (books balance, stock ledger matches) |

The dashboard figure is for a period that contains every invoice; the app's default "Today"
range touches far fewer rows. Optimisations made after the first run: import uses one read of
existing names/codes instead of a query per row (83 s → 2.6 s for 10k products); the monthly
chart is one grouped query; covering and "recent" indexes (list page 327 ms → 17 ms).

## Not automated

- On-device UI flows (Detox/Maestro) — the CI builds the APK but does not run an emulator.
- PDF rendering (done by the Android print system); the HTML is unit-tested.
- Camera scanning, biometrics and printing need a real device.
