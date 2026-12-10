# Database

One SQLCipher-encrypted SQLite file per phone: `<app files>/data/billing.db`. Only the Rust
engine opens it. Schema: [`rust-core/src/database/migrations/`](../../rust-core/src/database/migrations/) (`0001_init.sql`, then
`0002_document_links.sql`, an index for finding the documents made from a document).

## Settings on open

`PRAGMA key` (raw 256-bit key) → `foreign_keys = ON`, `journal_mode = WAL`,
`synchronous = FULL`, `busy_timeout = 5000`, `temp_store = MEMORY`. Then migrations run.

## Migrations

`database::MIGRATIONS` is an ordered list of SQL files; `PRAGMA user_version` records how many
have run. Each migration runs in a transaction together with the version bump, so a failed
migration leaves the database at the previous version. A database whose version is newer than
the app knows is refused (the app was downgraded) instead of being modified. Restored backups
are migrated to the current version before they replace the live data.

To add a migration: add `000N_name.sql`, append it to `MIGRATIONS`, never edit an applied one.

## Tables

| Table | Holds |
|---|---|
| `businesses` | Profiles: GSTIN, state, scheme, numbering format, defaults, UPI ID |
| `tax_rates` | Allowed GST rates per business (data, not code) |
| `categories` | Product categories |
| `parties` | Customers and suppliers (`kind` customer/supplier/both), opening balance, credit limit |
| `products` | Goods/services; `stock_milli` and `avg_cost` are caches of the movement ledger |
| `batches` | Batch numbers with expiry and per-batch stock |
| `stock_movements` | Every stock change (opening, sale, purchase, returns, adjustment, damaged, expired, reversal) — append-only |
| `number_series` | Next number per business / document type / financial year |
| `documents` | All billing documents (status final/cancelled, revision, totals, payment status, `client_ref`) |
| `document_lines` | Lines per revision, with the computed tax per line |
| `payments`, `payment_allocations` | Money in/out and how it settles documents (allocations are released, not deleted) |
| `expenses` | Expenses by category |
| `accounts`, `journal_entries`, `journal_lines` | Double-entry books; every entry balances |
| `audit_log` | Who-did-what trail of changes |
| `app_settings` | PIN hash and lockout state, last backup time, app preferences (`pref.*`) |

All ids are UUID v7 (time-ordered) text. Amounts are integer paise, quantities integer
thousandths, rates basis points.

## Invariants (checked by `engine.integrity`)

1. `PRAGMA integrity_check` is `ok` and `foreign_key_check` is empty.
2. Every journal entry balances (Σ debit = Σ credit).
3. For every product, `stock_milli` = Σ `stock_movements.qty_milli`.
4. For every document, `amount_paid` = Σ active allocations, and `balance_due` = total − paid.

## Append-only history

Triggers refuse deletes on `documents`, `document_lines`, `payments`, `payment_allocations`,
`stock_movements`, `journal_entries`, `journal_lines`, and updates on `journal_lines` and
`stock_movements`. Corrections are made by reversal entries, cancellation or revision.

## Indexes

Chosen for the screens' queries: documents by business+date, by party, recent first, open
(partial index on unpaid); unique `client_ref` for idempotent saves; products by name, SKU
(unique), barcode; parties by name, phone, GSTIN (unique per business); stock movements by
product and by reference; journal lines covering index on (business, account, party, debit,
credit) for balances; payments by date and party.
