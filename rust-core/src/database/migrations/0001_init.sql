-- 0001: initial schema of the offline billing app.
--
-- Conventions
--   * ids are UUID v7 text (time-ordered, generated in Rust)
--   * money is INTEGER paise; quantities INTEGER milli-units; rates INTEGER basis points
--   * dates are 'YYYY-MM-DD'; timestamps are RFC 3339 UTC text
--   * financial rows are never deleted: documents are cancelled, payments voided, and every
--     effect (stock movement, ledger posting) is reversed by a new row
--   * every table that belongs to a business carries business_id

CREATE TABLE businesses (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL,
    owner_name          TEXT,
    logo_path           TEXT,
    address             TEXT,
    city                TEXT,
    state_code          TEXT NOT NULL,
    pincode             TEXT,
    phone               TEXT,
    email               TEXT,
    gstin               TEXT,
    pan                 TEXT,
    category            TEXT NOT NULL DEFAULT 'retail',
    gst_scheme          TEXT NOT NULL DEFAULT 'regular'
                        CHECK (gst_scheme IN ('regular', 'composition', 'unregistered')),
    fy_start_month      INTEGER NOT NULL DEFAULT 4 CHECK (fy_start_month BETWEEN 1 AND 12),
    currency            TEXT NOT NULL DEFAULT 'INR',
    invoice_prefix      TEXT NOT NULL DEFAULT 'INV',
    number_format       TEXT NOT NULL DEFAULT '{prefix}/{fy}/{seq:4}',
    payment_terms_days  INTEGER NOT NULL DEFAULT 0,
    prices_include_tax  INTEGER NOT NULL DEFAULT 0,
    round_off           INTEGER NOT NULL DEFAULT 1,
    allow_negative_stock INTEGER NOT NULL DEFAULT 0,
    terms               TEXT,
    upi_id              TEXT,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    archived_at         TEXT
);

CREATE TABLE tax_rates (
    id              TEXT PRIMARY KEY,
    business_id     TEXT NOT NULL REFERENCES businesses(id),
    label           TEXT NOT NULL,
    rate_bp         INTEGER NOT NULL CHECK (rate_bp BETWEEN 0 AND 10000),
    cess_bp         INTEGER NOT NULL DEFAULT 0 CHECK (cess_bp >= 0),
    is_active       INTEGER NOT NULL DEFAULT 1,
    UNIQUE (business_id, rate_bp, cess_bp)
);

CREATE TABLE categories (
    id              TEXT PRIMARY KEY,
    business_id     TEXT NOT NULL REFERENCES businesses(id),
    name            TEXT NOT NULL,
    UNIQUE (business_id, name COLLATE NOCASE)
);

CREATE TABLE parties (
    id              TEXT PRIMARY KEY,
    business_id     TEXT NOT NULL REFERENCES businesses(id),
    kind            TEXT NOT NULL CHECK (kind IN ('customer', 'supplier', 'both')),
    name            TEXT NOT NULL,
    phone           TEXT,
    email           TEXT,
    address         TEXT,
    city            TEXT,
    state_code      TEXT,
    pincode         TEXT,
    gstin           TEXT,
    customer_type   TEXT NOT NULL DEFAULT 'retail',
    -- positive: the party owes us (receivable); negative: we owe the party (payable)
    opening_balance INTEGER NOT NULL DEFAULT 0,
    credit_limit    INTEGER NOT NULL DEFAULT 0,
    credit_days     INTEGER NOT NULL DEFAULT 0,
    notes           TEXT,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    archived_at     TEXT
);
CREATE INDEX ix_parties_business_name ON parties (business_id, name COLLATE NOCASE);
CREATE INDEX ix_parties_business_phone ON parties (business_id, phone);
CREATE UNIQUE INDEX ux_parties_gstin ON parties (business_id, gstin, kind) WHERE gstin IS NOT NULL;

CREATE TABLE products (
    id                  TEXT PRIMARY KEY,
    business_id         TEXT NOT NULL REFERENCES businesses(id),
    kind                TEXT NOT NULL DEFAULT 'goods' CHECK (kind IN ('goods', 'service')),
    name                TEXT NOT NULL,
    sku                 TEXT,
    barcode             TEXT,
    hsn_sac             TEXT,
    category_id         TEXT REFERENCES categories(id),
    brand               TEXT,
    description         TEXT,
    unit                TEXT NOT NULL DEFAULT 'PCS',
    purchase_price      INTEGER NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
    selling_price       INTEGER NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
    mrp                 INTEGER NOT NULL DEFAULT 0 CHECK (mrp >= 0),
    discount_bp         INTEGER NOT NULL DEFAULT 0 CHECK (discount_bp BETWEEN 0 AND 10000),
    gst_rate_bp         INTEGER NOT NULL DEFAULT 0 CHECK (gst_rate_bp BETWEEN 0 AND 10000),
    cess_rate_bp        INTEGER NOT NULL DEFAULT 0 CHECK (cess_rate_bp >= 0),
    tax_category        TEXT NOT NULL DEFAULT 'taxable',
    price_includes_tax  INTEGER NOT NULL DEFAULT 0,
    track_stock         INTEGER NOT NULL DEFAULT 1,
    -- cached balance; only ever changed together with a stock_movements row
    stock_milli         INTEGER NOT NULL DEFAULT 0,
    avg_cost            INTEGER NOT NULL DEFAULT 0,
    min_stock_milli     INTEGER NOT NULL DEFAULT 0,
    supplier_id         TEXT REFERENCES parties(id),
    image_path          TEXT,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    archived_at         TEXT
);
CREATE INDEX ix_products_business_name ON products (business_id, name COLLATE NOCASE);
CREATE UNIQUE INDEX ux_products_sku ON products (business_id, sku) WHERE sku IS NOT NULL;
CREATE INDEX ix_products_barcode ON products (business_id, barcode);

CREATE TABLE batches (
    id              TEXT PRIMARY KEY,
    product_id      TEXT NOT NULL REFERENCES products(id),
    batch_no        TEXT NOT NULL,
    expiry_date     TEXT,
    mrp             INTEGER NOT NULL DEFAULT 0,
    stock_milli     INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL,
    UNIQUE (product_id, batch_no)
);

-- The stock ledger: every change of a product's stock is one row here.
CREATE TABLE stock_movements (
    id              TEXT PRIMARY KEY,
    business_id     TEXT NOT NULL REFERENCES businesses(id),
    product_id      TEXT NOT NULL REFERENCES products(id),
    batch_id        TEXT REFERENCES batches(id),
    movement_date   TEXT NOT NULL,
    kind            TEXT NOT NULL CHECK (kind IN (
                        'opening', 'purchase', 'sale', 'sales_return', 'purchase_return',
                        'adjustment', 'damaged', 'expired', 'reversal')),
    qty_milli       INTEGER NOT NULL CHECK (qty_milli <> 0),
    unit_cost       INTEGER NOT NULL DEFAULT 0,
    ref_type        TEXT,
    ref_id          TEXT,
    reverses_id     TEXT REFERENCES stock_movements(id),
    note            TEXT,
    created_at      TEXT NOT NULL
);
CREATE INDEX ix_stock_movements_product ON stock_movements (product_id, movement_date);
CREATE INDEX ix_stock_movements_ref ON stock_movements (ref_type, ref_id);

CREATE TABLE number_series (
    business_id     TEXT NOT NULL REFERENCES businesses(id),
    doc_type        TEXT NOT NULL,
    fy_label        TEXT NOT NULL,
    next_no         INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (business_id, doc_type, fy_label)
);

CREATE TABLE documents (
    id                  TEXT PRIMARY KEY,
    business_id         TEXT NOT NULL REFERENCES businesses(id),
    doc_type            TEXT NOT NULL,
    number              TEXT NOT NULL,
    fy_label            TEXT NOT NULL,
    doc_date            TEXT NOT NULL,
    due_date            TEXT,
    client_ref          TEXT,
    party_id            TEXT REFERENCES parties(id),
    party_name          TEXT NOT NULL,
    party_phone         TEXT,
    party_gstin         TEXT,
    party_address       TEXT,
    place_of_supply     TEXT,
    interstate          INTEGER NOT NULL DEFAULT 0,
    sgst_label          TEXT NOT NULL DEFAULT 'SGST',
    tax_mode            TEXT NOT NULL CHECK (tax_mode IN ('gst', 'no_tax')),
    prices_include_tax  INTEGER NOT NULL DEFAULT 0,
    status              TEXT NOT NULL CHECK (status IN ('final', 'cancelled')),
    gross_total         INTEGER NOT NULL DEFAULT 0,
    discount_total      INTEGER NOT NULL DEFAULT 0,
    taxable_total       INTEGER NOT NULL DEFAULT 0,
    cgst_total          INTEGER NOT NULL DEFAULT 0,
    sgst_total          INTEGER NOT NULL DEFAULT 0,
    igst_total          INTEGER NOT NULL DEFAULT 0,
    cess_total          INTEGER NOT NULL DEFAULT 0,
    charges_total       INTEGER NOT NULL DEFAULT 0,
    round_off           INTEGER NOT NULL DEFAULT 0,
    grand_total         INTEGER NOT NULL DEFAULT 0,
    cost_total          INTEGER NOT NULL DEFAULT 0,
    amount_paid         INTEGER NOT NULL DEFAULT 0,
    balance_due         INTEGER NOT NULL DEFAULT 0,
    reference_id        TEXT REFERENCES documents(id),
    supplier_invoice_no TEXT,
    notes               TEXT,
    terms               TEXT,
    revision            INTEGER NOT NULL DEFAULT 1,
    cancelled_at        TEXT,
    cancel_reason       TEXT,
    created_at          TEXT NOT NULL,
    updated_at          TEXT NOT NULL,
    UNIQUE (business_id, doc_type, number)
);
CREATE UNIQUE INDEX ux_documents_client_ref ON documents (business_id, client_ref) WHERE client_ref IS NOT NULL;
CREATE INDEX ix_documents_business_date ON documents (business_id, doc_type, doc_date);
CREATE INDEX ix_documents_party ON documents (party_id, doc_date);
CREATE INDEX ix_documents_recent ON documents (business_id, doc_date, created_at);
CREATE INDEX ix_documents_open ON documents (business_id, status, balance_due) WHERE balance_due > 0;

CREATE TABLE document_lines (
    id              TEXT PRIMARY KEY,
    document_id     TEXT NOT NULL REFERENCES documents(id),
    line_no         INTEGER NOT NULL,
    product_id      TEXT REFERENCES products(id),
    description     TEXT NOT NULL,
    hsn_sac         TEXT,
    unit            TEXT NOT NULL DEFAULT 'PCS',
    qty_milli       INTEGER NOT NULL CHECK (qty_milli > 0),
    unit_price      INTEGER NOT NULL,
    discount_bp     INTEGER NOT NULL DEFAULT 0,
    discount_amount INTEGER NOT NULL DEFAULT 0,
    gst_rate_bp     INTEGER NOT NULL DEFAULT 0,
    cess_rate_bp    INTEGER NOT NULL DEFAULT 0,
    tax_category    TEXT NOT NULL DEFAULT 'taxable',
    is_charge       INTEGER NOT NULL DEFAULT 0,
    gross           INTEGER NOT NULL,
    discount        INTEGER NOT NULL,
    taxable         INTEGER NOT NULL,
    cgst            INTEGER NOT NULL,
    sgst            INTEGER NOT NULL,
    igst            INTEGER NOT NULL,
    cess            INTEGER NOT NULL,
    total           INTEGER NOT NULL,
    unit_cost       INTEGER NOT NULL DEFAULT 0,
    batch_no        TEXT,
    expiry_date     TEXT,
    -- lines of every revision are kept; the document's current lines have its revision
    revision        INTEGER NOT NULL DEFAULT 1,
    UNIQUE (document_id, revision, line_no)
);
CREATE INDEX ix_document_lines_product ON document_lines (product_id);

CREATE TABLE payments (
    id              TEXT PRIMARY KEY,
    business_id     TEXT NOT NULL REFERENCES businesses(id),
    party_id        TEXT REFERENCES parties(id),
    direction       TEXT NOT NULL CHECK (direction IN ('in', 'out')),
    payment_date    TEXT NOT NULL,
    amount          INTEGER NOT NULL CHECK (amount > 0),
    mode            TEXT NOT NULL CHECK (mode IN ('cash', 'upi', 'bank', 'card', 'cheque', 'other')),
    reference       TEXT,
    notes           TEXT,
    is_refund       INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'void')),
    void_reason     TEXT,
    client_ref      TEXT,
    created_at      TEXT NOT NULL
);
CREATE INDEX ix_payments_business_date ON payments (business_id, payment_date);
CREATE INDEX ix_payments_party ON payments (party_id);
CREATE UNIQUE INDEX ux_payments_client_ref ON payments (business_id, client_ref) WHERE client_ref IS NOT NULL;

CREATE TABLE payment_allocations (
    id              TEXT PRIMARY KEY,
    payment_id      TEXT NOT NULL REFERENCES payments(id),
    document_id     TEXT NOT NULL REFERENCES documents(id),
    amount          INTEGER NOT NULL CHECK (amount > 0),
    created_at      TEXT NOT NULL,
    -- set when the document is cancelled or the payment voided: the money becomes an advance
    released_at     TEXT,
    release_reason  TEXT
);
CREATE INDEX ix_payment_allocations_payment ON payment_allocations (payment_id);
CREATE INDEX ix_payment_allocations_document ON payment_allocations (document_id);

CREATE TABLE expenses (
    id              TEXT PRIMARY KEY,
    business_id     TEXT NOT NULL REFERENCES businesses(id),
    expense_date    TEXT NOT NULL,
    category        TEXT NOT NULL,
    amount          INTEGER NOT NULL CHECK (amount > 0),
    mode            TEXT NOT NULL CHECK (mode IN ('cash', 'upi', 'bank', 'card', 'cheque', 'other')),
    notes           TEXT,
    receipt_path    TEXT,
    status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'void')),
    created_at      TEXT NOT NULL
);
CREATE INDEX ix_expenses_business_date ON expenses (business_id, expense_date);

-- Chart of accounts and double-entry journal.
CREATE TABLE accounts (
    business_id     TEXT NOT NULL REFERENCES businesses(id),
    code            TEXT NOT NULL,
    name            TEXT NOT NULL,
    kind            TEXT NOT NULL CHECK (kind IN ('asset', 'liability', 'equity', 'income', 'expense')),
    is_system       INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (business_id, code)
);

CREATE TABLE journal_entries (
    id              TEXT PRIMARY KEY,
    business_id     TEXT NOT NULL REFERENCES businesses(id),
    entry_date      TEXT NOT NULL,
    source_type     TEXT NOT NULL,
    source_id       TEXT,
    narration       TEXT,
    reverses_id     TEXT REFERENCES journal_entries(id),
    created_at      TEXT NOT NULL
);
CREATE INDEX ix_journal_entries_source ON journal_entries (source_type, source_id);
CREATE INDEX ix_journal_entries_date ON journal_entries (business_id, entry_date);

CREATE TABLE journal_lines (
    id              TEXT PRIMARY KEY,
    entry_id        TEXT NOT NULL REFERENCES journal_entries(id),
    business_id     TEXT NOT NULL,
    account_code    TEXT NOT NULL,
    party_id        TEXT REFERENCES parties(id),
    debit           INTEGER NOT NULL DEFAULT 0 CHECK (debit >= 0),
    credit          INTEGER NOT NULL DEFAULT 0 CHECK (credit >= 0),
    CHECK ((debit = 0) <> (credit = 0)),
    FOREIGN KEY (business_id, account_code) REFERENCES accounts(business_id, code)
);
-- covering index: party balances and account totals are computed without touching the table
CREATE INDEX ix_journal_lines_account ON journal_lines (business_id, account_code, party_id, debit, credit);
CREATE INDEX ix_journal_lines_party ON journal_lines (party_id);
CREATE INDEX ix_journal_lines_entry ON journal_lines (entry_id);

CREATE TABLE audit_log (
    id              TEXT PRIMARY KEY,
    business_id     TEXT,
    entity          TEXT NOT NULL,
    entity_id       TEXT,
    action          TEXT NOT NULL,
    detail          TEXT,
    created_at      TEXT NOT NULL
);
CREATE INDEX ix_audit_log_entity ON audit_log (entity, entity_id);

CREATE TABLE app_settings (
    key             TEXT PRIMARY KEY,
    value           TEXT NOT NULL
);

-- Financial history is append-only: the database itself refuses to delete it.
CREATE TRIGGER no_delete_documents BEFORE DELETE ON documents
BEGIN SELECT RAISE(ABORT, 'documents cannot be deleted; cancel them instead'); END;
CREATE TRIGGER no_delete_document_lines BEFORE DELETE ON document_lines
BEGIN SELECT RAISE(ABORT, 'document lines cannot be deleted'); END;
CREATE TRIGGER no_delete_payments BEFORE DELETE ON payments
BEGIN SELECT RAISE(ABORT, 'payments cannot be deleted; void them instead'); END;
CREATE TRIGGER no_delete_stock_movements BEFORE DELETE ON stock_movements
BEGIN SELECT RAISE(ABORT, 'stock movements cannot be deleted; reverse them instead'); END;
CREATE TRIGGER no_delete_journal_entries BEFORE DELETE ON journal_entries
BEGIN SELECT RAISE(ABORT, 'journal entries cannot be deleted; reverse them instead'); END;
CREATE TRIGGER no_delete_journal_lines BEFORE DELETE ON journal_lines
BEGIN SELECT RAISE(ABORT, 'journal lines cannot be deleted'); END;
CREATE TRIGGER no_delete_payment_allocations BEFORE DELETE ON payment_allocations
BEGIN SELECT RAISE(ABORT, 'payment allocations cannot be deleted; release them instead'); END;
CREATE TRIGGER no_update_journal_lines BEFORE UPDATE ON journal_lines
BEGIN SELECT RAISE(ABORT, 'journal lines are immutable'); END;
CREATE TRIGGER no_update_stock_movements BEFORE UPDATE ON stock_movements
BEGIN SELECT RAISE(ABORT, 'stock movements are immutable'); END;
