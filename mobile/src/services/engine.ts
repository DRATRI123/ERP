/**
 * The only way the app reads or writes business data: a call into the Rust engine.
 * TypeScript never opens SQLite; the engine owns the database, every rule and every
 * transaction.
 */
import { BillingCore } from '../../modules/billing-core/src';
import type {
  BackupPreview,
  BillDocument,
  Business,
  BusinessInput,
  Constants,
  Dashboard,
  DocumentInput,
  DocumentPreview,
  Expense,
  ImportPreview,
  Ledger,
  Party,
  PartyInput,
  Payment,
  PaymentInput,
  Product,
  ProductInput,
  ReportResult,
  StockMovement,
} from '../models/types';

export class EngineError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly field?: string,
  ) {
    super(message);
    this.name = 'EngineError';
  }
}

type Transport = (method: string, payload: string) => Promise<string>;

let transport: Transport | null = BillingCore ? (m, p) => BillingCore!.call(m, p) : null;

/** Tests inject a transport (e.g. a fake engine) here. */
export function setTransport(t: Transport | null) {
  transport = t;
}

export function engineAvailable(): boolean {
  return transport !== null;
}

export async function call<T>(method: string, payload: object = {}): Promise<T> {
  if (!transport) {
    throw new EngineError(
      'no_engine',
      'The billing engine is not available in this build. Install the Android app built with the Rust core.',
    );
  }
  const raw = await transport(method, JSON.stringify(payload));
  let envelope: { ok: boolean; data?: T; error?: { code: string; message: string; field?: string } };
  try {
    envelope = JSON.parse(raw);
  } catch {
    throw new EngineError('internal', 'The engine returned an unreadable answer');
  }
  if (!envelope.ok) {
    const e = envelope.error ?? { code: 'internal', message: 'Unknown error' };
    throw new EngineError(e.code, e.message, e.field);
  }
  return envelope.data as T;
}

type Biz = { business_id: string };

/** Typed wrappers for every engine method the app uses. */
export const api = {
  open: (path: string, key: string) => call<{ schema_version: number; engine_version: string }>('engine.open', { path, key }),
  close: () => call<null>('engine.close'),
  info: () => call<{ engine_version: string; schema_version: number; open: boolean }>('engine.info'),
  integrity: () => call<{ ok: boolean; sqlite: string; stock_mismatches: string[]; document_mismatches: string[]; unbalanced_journal_entries: number }>('engine.integrity'),
  constants: () => call<Constants>('meta.constants'),
  settings: {
    get: <T>(key: `pref.${string}`) => call<T | null>('settings.get', { key }),
    set: (key: `pref.${string}`, value: unknown) => call<null>('settings.set', { key, value }),
  },

  business: {
    list: () => call<Business[]>('business.list'),
    get: (b: Biz) => call<Business>('business.get', b),
    create: (business: BusinessInput) => call<Business>('business.create', { business }),
    update: (b: Biz, business: BusinessInput) => call<Business>('business.update', { ...b, business }),
    archive: (b: Biz) => call<null>('business.archive', b),
    taxRates: (b: Biz) => call<{ id: string; label: string; rate_bp: number; cess_bp: number; is_active: boolean }[]>('tax_rate.list', b),
    upsertTaxRate: (b: Biz, rate: { label?: string; rate_bp: number; cess_bp?: number; is_active?: boolean }) =>
      call<null>('tax_rate.upsert', { ...b, rate }),
  },

  products: {
    list: (b: Biz, query: { search?: string; low_stock_only?: boolean; kind?: string; limit?: number; offset?: number; include_archived?: boolean } = {}) =>
      call<Product[]>('product.list', { ...b, query }),
    get: (b: Biz, id: string) => call<Product>('product.get', { ...b, id }),
    findByCode: (b: Biz, code: string) => call<Product | null>('product.find_by_code', { ...b, code }),
    create: (b: Biz, product: ProductInput) => call<Product>('product.create', { ...b, product }),
    update: (b: Biz, id: string, product: ProductInput) => call<Product>('product.update', { ...b, id, product }),
    archive: (b: Biz, id: string) => call<null>('product.archive', { ...b, id }),
    restore: (b: Biz, id: string) => call<null>('product.restore', { ...b, id }),
    duplicate: (b: Biz, id: string) => call<Product>('product.duplicate', { ...b, id }),
    categories: (b: Biz) => call<{ id: string; name: string; products: number }[]>('category.list', b),
    movements: (b: Biz, product_id: string, limit = 200) => call<StockMovement[]>('stock.movements', { ...b, product_id, limit }),
    adjust: (b: Biz, adjustment: { product_id: string; kind: 'adjustment' | 'damaged' | 'expired'; qty: number; date: string; note: string; batch_no?: string }) =>
      call<{ ref_id: string }>('stock.adjust', { ...b, adjustment }),
  },

  parties: {
    list: (b: Biz, query: { kind?: string; search?: string; only_outstanding?: boolean; limit?: number; offset?: number } = {}) =>
      call<Party[]>('party.list', { ...b, query }),
    get: (b: Biz, id: string) => call<Party>('party.get', { ...b, id }),
    findByPhone: (b: Biz, phone: string) => call<Party | null>('party.find_by_phone', { ...b, phone }),
    create: (b: Biz, party: PartyInput) => call<Party>('party.create', { ...b, party }),
    update: (b: Biz, id: string, party: PartyInput) => call<Party>('party.update', { ...b, id, party }),
    archive: (b: Biz, id: string) => call<null>('party.archive', { ...b, id }),
    ledger: (b: Biz, party_id: string, from?: string, to?: string) => call<Ledger>('party.ledger', { ...b, party_id, from, to }),
  },

  documents: {
    preview: (b: Biz, document: DocumentInput) => call<DocumentPreview>('document.preview', { ...b, document }),
    create: (b: Biz, document: DocumentInput) => call<BillDocument>('document.create', { ...b, document }),
    update: (b: Biz, id: string, document: DocumentInput) => call<BillDocument>('document.update', { ...b, id, document }),
    cancel: (b: Biz, id: string, reason: string) => call<BillDocument>('document.cancel', { ...b, id, reason }),
    get: (b: Biz, id: string) => call<BillDocument>('document.get', { ...b, id }),
    list: (b: Biz, query: { doc_types?: string[]; party_id?: string; from?: string; to?: string; status?: string; payment_status?: string; search?: string; limit?: number; offset?: number } = {}) =>
      call<BillDocument[]>('document.list', { ...b, query }),
    convert: (b: Biz, id: string, to: string) => call<DocumentInput>('document.convert', { ...b, id, to }),
  },

  payments: {
    record: (b: Biz, payment: PaymentInput) => call<Payment>('payment.record', { ...b, payment }),
    allocate: (b: Biz, id: string, allocations: { document_id: string; amount: number }[]) => call<Payment>('payment.allocate', { ...b, id, allocations }),
    void: (b: Biz, id: string, reason: string) => call<Payment>('payment.void', { ...b, id, reason }),
    get: (b: Biz, id: string) => call<Payment>('payment.get', { ...b, id }),
    list: (b: Biz, query: { party_id?: string; document_id?: string; direction?: string; from?: string; to?: string; limit?: number; offset?: number } = {}) =>
      call<Payment[]>('payment.list', { ...b, query }),
  },

  expenses: {
    create: (b: Biz, expense: { date: string; category: string; amount: number; mode: string; notes?: string; receipt_path?: string | null }) =>
      call<Expense>('expense.create', { ...b, expense }),
    void: (b: Biz, id: string, reason: string) => call<Expense>('expense.void', { ...b, id, reason }),
    list: (b: Biz, query: { from?: string; to?: string; category?: string; limit?: number; offset?: number } = {}) => call<Expense[]>('expense.list', { ...b, query }),
  },

  trialBalance: (b: Biz, to?: string) => call<{ code: string; name: string; kind: string; debit: number; credit: number; balance: number }[]>('accounting.trial_balance', { ...b, to }),
  dashboard: (b: Biz, from: string, to: string) => call<Dashboard>('dashboard.get', { ...b, from, to }),
  report: (b: Biz, name: string, period: { from?: string; to?: string; group?: string; days?: number }) =>
    call<ReportResult>('report.get', { ...b, name, ...period }),

  imports: {
    previewProducts: (b: Biz, rows: ProductInput[]) => call<ImportPreview>('import.products.preview', { ...b, rows }),
    commitProducts: (b: Biz, rows: ProductInput[]) => call<{ added: number }>('import.products.commit', { ...b, rows }),
    previewParties: (b: Biz, rows: PartyInput[]) => call<ImportPreview>('import.parties.preview', { ...b, rows }),
    commitParties: (b: Biz, rows: PartyInput[]) => call<{ added: number }>('import.parties.commit', { ...b, rows }),
  },

  security: {
    status: () => call<{ pin_set: boolean; last_backup_at: string | null }>('security.status'),
    setPin: (pin: string, current?: string) => call<null>('security.set_pin', { pin, current }),
    verifyPin: (pin: string) => call<{ ok: boolean; pin_set: boolean; failures: number; locked_seconds: number }>('security.verify_pin', { pin }),
    clearPin: (pin: string) => call<null>('security.clear_pin', { pin }),
  },

  backup: {
    create: (path: string, passphrase: string) => call<{ path: string; size_bytes: number; manifest: NonNullable<BackupPreview['manifest']> }>('backup.create', { path, passphrase }),
    inspect: (path: string, passphrase: string) => call<BackupPreview>('backup.inspect', { path, passphrase }),
    restore: (path: string, passphrase: string) => call<{ restored: boolean; previous_copy: string }>('backup.restore', { path, passphrase, confirm: true }),
  },

  util: {
    validateGstin: (gstin: string) => call<{ valid: boolean; message?: string; state_code?: string; state_name?: string; pan?: string }>('util.validate_gstin', { gstin }),
    amountInWords: (amount: number) => call<string>('util.amount_in_words', { amount }),
    qrSvg: (text: string) => call<string>('util.qr_svg', { text }),
    upiLink: (upi_id: string, payee: string, amount?: number, note?: string) => call<string>('util.upi_link', { upi_id, payee, amount, note }),
  },
};
