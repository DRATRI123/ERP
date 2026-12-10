/**
 * Types mirroring the Rust engine's JSON (rust-core/src). Money is integer paise, quantities
 * are integer milli-units and rates are basis points — never floating point.
 */

export type Paise = number;
export type Milli = number;
export type Bp = number;

export interface Business {
  id: string;
  name: string;
  owner_name: string | null;
  logo_path: string | null;
  address: string | null;
  city: string | null;
  state_code: string;
  pincode: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  pan: string | null;
  category: string;
  gst_scheme: 'regular' | 'composition' | 'unregistered';
  fy_start_month: number;
  currency: string;
  invoice_prefix: string;
  number_format: string;
  payment_terms_days: number;
  prices_include_tax: boolean;
  round_off: boolean;
  allow_negative_stock: boolean;
  terms: string | null;
  upi_id: string | null;
  created_at: string;
  updated_at: string;
}

export type BusinessInput = Partial<Omit<Business, 'id' | 'created_at' | 'updated_at'>> & {
  name: string;
  state_code: string;
};

export type TaxCategory = 'taxable' | 'exempt' | 'nil_rated' | 'non_gst' | 'zero_rated';

export interface Product {
  id: string;
  kind: 'goods' | 'service';
  name: string;
  sku: string | null;
  barcode: string | null;
  hsn_sac: string | null;
  category_id: string | null;
  category: string | null;
  brand: string | null;
  description: string | null;
  unit: string;
  purchase_price: Paise;
  selling_price: Paise;
  mrp: Paise;
  discount_bp: Bp;
  gst_rate_bp: Bp;
  cess_rate_bp: Bp;
  tax_category: TaxCategory;
  price_includes_tax: boolean;
  track_stock: boolean;
  stock: Milli;
  avg_cost: Paise;
  min_stock: Milli;
  supplier_id: string | null;
  image_path: string | null;
  archived_at: string | null;
  low_stock: boolean;
}

export interface ProductInput {
  kind?: 'goods' | 'service';
  name: string;
  sku?: string | null;
  barcode?: string | null;
  hsn_sac?: string | null;
  category?: string | null;
  brand?: string | null;
  description?: string | null;
  unit?: string;
  purchase_price: Paise;
  selling_price: Paise;
  mrp: Paise;
  discount_bp?: Bp;
  gst_rate_bp: Bp;
  cess_rate_bp?: Bp;
  price_includes_tax?: boolean;
  track_stock?: boolean;
  opening_stock?: Milli;
  min_stock?: Milli;
  supplier_id?: string | null;
  image_path?: string | null;
  batch_no?: string | null;
  expiry_date?: string | null;
}

export type PartyKind = 'customer' | 'supplier' | 'both';

export interface Party {
  id: string;
  kind: PartyKind;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state_code: string | null;
  pincode: string | null;
  gstin: string | null;
  customer_type: string;
  opening_balance: Paise;
  credit_limit: Paise;
  credit_days: number;
  notes: string | null;
  archived_at: string | null;
  /** positive: they owe us; negative: we owe them */
  balance: Paise;
}

export interface PartyInput {
  kind: PartyKind;
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state_code?: string | null;
  pincode?: string | null;
  gstin?: string | null;
  customer_type?: string;
  opening_balance?: Paise;
  credit_limit?: Paise;
  credit_days?: number;
  notes?: string | null;
}

export type DocType =
  | 'sales_invoice'
  | 'credit_note'
  | 'estimate'
  | 'quotation'
  | 'proforma'
  | 'delivery_challan'
  | 'purchase_invoice'
  | 'debit_note'
  | 'purchase_order';

export type PaymentMode = 'cash' | 'upi' | 'bank' | 'card' | 'cheque' | 'other';

export interface LineIn {
  product_id?: string | null;
  description?: string | null;
  hsn_sac?: string | null;
  unit?: string | null;
  qty: Milli;
  unit_price?: Paise | null;
  discount_bp?: Bp;
  discount_amount?: Paise;
  gst_rate_bp?: Bp | null;
  cess_rate_bp?: Bp | null;
  price_includes_tax?: boolean | null;
  batch_no?: string | null;
  expiry_date?: string | null;
}

export interface ChargeInput {
  label: string;
  amount: Paise;
  gst_rate_bp: Bp;
  price_includes_tax?: boolean;
}

export interface PaymentSplit {
  mode: PaymentMode;
  amount: Paise;
  reference?: string | null;
}

export interface DocumentInput {
  doc_type: DocType;
  doc_date: string;
  due_date?: string | null;
  client_ref?: string | null;
  party_id?: string | null;
  party_name?: string | null;
  party_phone?: string | null;
  place_of_supply?: string | null;
  prices_include_tax?: boolean | null;
  round_off?: boolean | null;
  lines: LineIn[];
  charges?: ChargeInput[];
  payments?: PaymentSplit[];
  notes?: string | null;
  terms?: string | null;
  reference_id?: string | null;
  supplier_invoice_no?: string | null;
  override_credit_limit?: boolean;
}

export interface LineTax {
  gross: Paise;
  discount: Paise;
  taxable: Paise;
  cgst: Paise;
  sgst: Paise;
  igst: Paise;
  cess: Paise;
  total: Paise;
}

export interface TaxBreakup {
  rate_bp: Bp;
  taxable: Paise;
  cgst: Paise;
  sgst: Paise;
  igst: Paise;
  cess: Paise;
}

export interface DocumentTotals {
  lines: LineTax[];
  charges: LineTax[];
  gross_total: Paise;
  discount_total: Paise;
  taxable_total: Paise;
  charges_total: Paise;
  cgst_total: Paise;
  sgst_total: Paise;
  igst_total: Paise;
  cess_total: Paise;
  tax_total: Paise;
  round_off: Paise;
  grand_total: Paise;
  breakup: TaxBreakup[];
  total_qty: Milli;
}

export interface DocumentPreview {
  totals: DocumentTotals;
  interstate: boolean;
  charge_tax: boolean;
  place_of_supply: string | null;
  sgst_label: string;
  amount_in_words: string;
  title: string;
}

export interface DocumentLine extends LineTax {
  id: string;
  line_no: number;
  product_id: string | null;
  description: string;
  hsn_sac: string | null;
  unit: string;
  qty: Milli;
  unit_price: Paise;
  discount_bp: Bp;
  discount_amount: Paise;
  gst_rate_bp: Bp;
  cess_rate_bp: Bp;
  tax_category: TaxCategory;
  is_charge: boolean;
  batch_no: string | null;
  expiry_date: string | null;
}

export interface BillDocument {
  id: string;
  doc_type: DocType;
  title: string;
  number: string;
  fy_label: string;
  doc_date: string;
  due_date: string | null;
  party_id: string | null;
  party_name: string;
  party_phone: string | null;
  party_gstin: string | null;
  party_address: string | null;
  place_of_supply: string | null;
  place_of_supply_name: string | null;
  interstate: boolean;
  sgst_label: string;
  tax_mode: 'gst' | 'no_tax';
  prices_include_tax: boolean;
  status: 'final' | 'cancelled';
  gross_total: Paise;
  discount_total: Paise;
  taxable_total: Paise;
  cgst_total: Paise;
  sgst_total: Paise;
  igst_total: Paise;
  cess_total: Paise;
  charges_total: Paise;
  round_off: Paise;
  grand_total: Paise;
  amount_paid: Paise;
  balance_due: Paise;
  payment_status: 'paid' | 'partial' | 'unpaid' | 'cancelled' | 'n/a';
  reference_id: string | null;
  supplier_invoice_no: string | null;
  notes: string | null;
  terms: string | null;
  revision: number;
  cancelled_at: string | null;
  cancel_reason: string | null;
  created_at: string;
  amount_in_words: string;
  /** Documents made from this one; filled by documents.get only. */
  converted_to: LinkedDocument[];
  lines: DocumentLine[];
  breakup: TaxBreakup[];
}

export interface LinkedDocument {
  id: string;
  doc_type: DocType;
  number: string;
  doc_date: string;
  grand_total: Paise;
}

export interface Payment {
  id: string;
  party_id: string | null;
  party_name: string | null;
  direction: 'in' | 'out';
  date: string;
  amount: Paise;
  mode: PaymentMode;
  reference: string | null;
  notes: string | null;
  is_refund: boolean;
  status: 'active' | 'void';
  void_reason: string | null;
  unallocated: Paise;
  allocations: { document_id: string; number: string; doc_type: DocType; amount: Paise; released: boolean }[];
}

export interface PaymentInput {
  party_id?: string | null;
  direction: 'in' | 'out';
  date: string;
  amount: Paise;
  mode: PaymentMode;
  reference?: string | null;
  notes?: string | null;
  allocations?: { document_id: string; amount: Paise }[];
  auto_allocate?: boolean;
  client_ref?: string | null;
}

export interface Expense {
  id: string;
  date: string;
  category: string;
  amount: Paise;
  mode: PaymentMode;
  notes: string | null;
  receipt_path: string | null;
  status: 'active' | 'void';
}

export interface StockMovement {
  id: string;
  date: string;
  kind: string;
  qty: Milli;
  unit_cost: Paise;
  ref_type: string | null;
  ref_id: string | null;
  ref_number: string | null;
  batch_no: string | null;
  note: string | null;
  balance: Milli;
}

export interface Dashboard {
  from: string;
  to: string;
  revenue: Paise;
  revenue_excl_tax: Paise;
  invoices: number;
  purchases: Paise;
  expenses: Paise;
  collections: Paise;
  paid_out: Paise;
  cost_of_goods: Paise;
  gross_margin: Paise;
  profit_estimate: Paise;
  receivables: Paise;
  payables: Paise;
  overdue: Paise;
  counts: { customers: number; suppliers: number; products: number; low_stock: number };
  recent_invoices: { id: string; number: string; doc_date: string; party_name: string; grand_total: Paise; balance_due: Paise; status: string }[];
  recent_payments: { id: string; payment_date: string; direction: 'in' | 'out'; amount: Paise; mode: PaymentMode; party_name: string }[];
  low_stock: { id: string; name: string; unit: string; stock_milli: Milli; min_stock_milli: Milli }[];
  monthly: { month: string; revenue: Paise; purchases: Paise; expenses: Paise }[];
}

export interface Ledger {
  opening: Paise;
  closing: Paise;
  rows: { date: string; source_type: string; source_id: string | null; narration: string | null; debit: Paise; credit: Paise; balance: Paise }[];
}

export interface ReportResult {
  report: string;
  from: string;
  to: string;
  rows: Record<string, unknown>[];
}

export interface Constants {
  states: { code: string; name: string }[];
  units: string[];
  business_categories: string[];
  expense_categories: { key: string; name: string }[];
  payment_modes: PaymentMode[];
  doc_types: { code: DocType; title: string; prefix: string; side: 'sales' | 'purchase'; stock: number; posts: boolean; payment_direction: 'in' | 'out' | null; party_required: boolean }[];
  default_gst_rates_bp: Bp[];
  reports: string[];
}

export interface BackupPreview {
  path: string;
  size_bytes: number;
  schema_version: number;
  compatible: boolean;
  integrity_ok: boolean;
  problems: string[];
  manifest: {
    created_at: string;
    schema_version: number;
    app_version: string;
    businesses: string[];
    documents: number;
    products: number;
    parties: number;
    payments: number;
  } | null;
}

export interface ImportPreview {
  total: number;
  valid: number;
  duplicates: number;
  invalid: number;
  rows: { row: number; ok: boolean; duplicate: boolean; errors: string[] }[];
}
