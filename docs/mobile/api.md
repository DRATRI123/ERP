# Engine API

One function: `call(method, payload) → answer`, all JSON strings.

- Android: `BillingCore.call(method, payload)` (Expo module, async) → JNI
  `Java_expo_modules_billingcore_RustBridge_nativeCall`.
- C ABI: `bc_call(method, payload) -> *mut c_char`, free with `bc_free`.
- Rust tests: `Engine::call`.
- TypeScript: `mobile/src/services/engine.ts` wraps each method with types (`api.*`).

## Envelope

```json
{"ok": true, "data": ...}
{"ok": false, "error": {"code": "validation", "message": "GSTIN check digit is wrong", "field": "gstin"}}
```

| code | meaning |
|---|---|
| `validation` | Input refused; `field` names the input when there is one |
| `not_found` | Id does not exist in this business |
| `conflict` | Would break uniqueness (duplicate barcode, phone, number) |
| `not_open` | `engine.open` has not been called (or failed) |
| `backup` | Backup could not be written, read or restored |
| `integrity` | A consistency check failed |
| `database` | SQLite error (including a wrong key) |
| `bad_request` | Unknown method or malformed JSON |
| `internal` | Unexpected failure; panics are caught and reported here, never crash the app |

Business-scoped methods take `business_id`.

## Methods

| Method | Payload | Returns |
|---|---|---|
| `engine.open` | `path`, `key` (64 hex chars) | schema and engine version |
| `engine.close`, `engine.info`, `engine.integrity` | — | — / versions / integrity report |
| `meta.constants` | — | states, units, categories, payment modes, document types, rates, report names |
| `settings.get` / `settings.set` | `key` (must start with `pref.`), `value` | stored JSON |
| `business.create` / `update` / `get` / `list` / `archive` | `business` | business |
| `tax_rate.list` / `tax_rate.upsert` | `rate` | rates |
| `product.create` / `update` / `get` / `list` / `find_by_code` / `archive` / `restore` / `duplicate` | `product`, `id`, `query`, `code` | product(s) |
| `category.list` | — | categories with product counts |
| `stock.adjust` | `adjustment {product_id, kind, qty, date, note, batch_no}` | `ref_id` |
| `stock.movements`, `stock.batches` | `product_id` | movements with running balance / batches |
| `party.create` / `update` / `get` / `list` / `find_by_phone` / `archive` | `party`, `query` | party(ies) with balance |
| `party.ledger` | `party_id`, `from`, `to` | opening, rows with running balance, closing |
| `document.preview` | `document` | totals, tax split, words, title — nothing saved |
| `document.create` | `document` (with optional `payments`, `client_ref`, `override_credit_limit`) | document |
| `document.update` | `id`, `document` | new revision |
| `document.cancel` | `id`, `reason` | cancelled document |
| `document.get` / `list` | `id` / `query` | document(s); `get` also returns `converted_to`, the documents made from it (cancelled ones left out) |
| `document.convert` | `id`, `to` | a `document` input ready to edit and create. Allowed: estimate/quotation/proforma/challan → invoice, invoice → credit note or challan, purchase order → purchase bill, purchase bill → debit note |
| `payment.record` | `payment {party_id, direction, amount, mode, allocations[] or auto_allocate, client_ref}` | payment |
| `payment.allocate` / `void` / `get` / `list` | | payment(s) |
| `expense.create` / `void` / `list` | | expense(s) |
| `accounting.trial_balance` / `ledger` / `journal` | | books |
| `dashboard.get` | `from`, `to` | dashboard figures |
| `report.get` | `name`, `from`, `to`, `group`, `days` | `{report, from, to, rows}` |
| `import.products.preview` / `commit`, `import.parties.preview` / `commit` | `rows` | preview / `{added}` |
| `security.status` / `set_pin` (`pin`, `current`) / `verify_pin` / `clear_pin` | | |
| `backup.create` | `path`, `passphrase` | path, size, manifest |
| `backup.inspect` | `path`, `passphrase` | preview: manifest, compatible, integrity, problems |
| `backup.restore` | `path`, `passphrase`, `confirm: true` | `{restored, previous_copy}` |
| `util.validate_gstin`, `amount_in_words`, `format_inr`, `parse_rupees`, `qr_svg`, `upi_link` | | |

Reports: `sales_register`, `sales_by_period`, `sales_by_product`, `sales_by_customer`,
`sales_by_payment_mode`, `gst_summary`, `hsn_summary`, `purchase_register`,
`purchases_by_supplier`, `purchases_by_product`, `purchases_by_period`, `stock_summary`,
`stock_movement_summary`, `low_stock`, `expiring_batches`, `receivables`, `payables`,
`cash_flow`, `expense_summary`, `profit_estimate`, `daily_collection`, `trial_balance`.
