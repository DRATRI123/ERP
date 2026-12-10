/** Every route in the app in one place, so links are checked by the compiler. */
import type { DocType } from '../models/types';

export const routes = {
  home: '/' as const,
  billing: '/billing' as const,
  products: '/products' as const,
  reports: '/reports' as const,
  settings: '/settings' as const,
  newBill: (type: DocType = 'sales_invoice', extra: { from?: string; edit?: string; party?: string } = {}) => ({ pathname: '/bill/new' as const, params: { type, ...extra } }),
  document: (id: string) => ({ pathname: '/document/[id]' as const, params: { id } }),
  product: (id: string | 'new') => ({ pathname: '/product/[id]' as const, params: { id } }),
  stockAdjust: (product: string) => ({ pathname: '/stock-adjust' as const, params: { product } }),
  parties: (kind: 'customer' | 'supplier' = 'customer') => ({ pathname: '/parties' as const, params: { kind } }),
  party: (id: string | 'new', kind?: 'customer' | 'supplier') => ({ pathname: '/party/[id]' as const, params: kind ? { id, kind } : { id } }),
  payment: (p: { party?: string; direction?: 'in' | 'out'; document?: string } = {}) => ({ pathname: '/payment' as const, params: p }),
  payments: '/payments' as const,
  expenses: '/expenses' as const,
  report: (name: string) => ({ pathname: '/report/[name]' as const, params: { name } }),
  business: (id: string | 'new') => ({ pathname: '/business/[id]' as const, params: { id } }),
  invoiceSettings: '/invoice-settings' as const,
  printer: '/printer' as const,
  security: '/security' as const,
  backup: '/backup' as const,
  importData: '/import' as const,
  scan: '/scan' as const,
};

export const REPORT_GROUPS: { title: string; items: { name: string; label: string; hint?: string }[] }[] = [
  {
    title: 'Sales',
    items: [
      { name: 'sales_register', label: 'Sales register' },
      { name: 'sales_by_period', label: 'Sales by day / month' },
      { name: 'sales_by_product', label: 'Sales by product' },
      { name: 'sales_by_customer', label: 'Sales by customer' },
      { name: 'sales_by_payment_mode', label: 'Collections by payment mode' },
      { name: 'daily_collection', label: 'Daily collection' },
    ],
  },
  {
    title: 'GST',
    items: [
      { name: 'gst_summary', label: 'GST summary (output & input)', hint: 'Working figures for your return — verify before filing' },
      { name: 'hsn_summary', label: 'HSN-wise summary' },
    ],
  },
  {
    title: 'Purchases',
    items: [
      { name: 'purchase_register', label: 'Purchase register' },
      { name: 'purchases_by_supplier', label: 'Purchases by supplier' },
      { name: 'purchases_by_product', label: 'Purchases by product' },
      { name: 'purchases_by_period', label: 'Purchases by day / month' },
    ],
  },
  {
    title: 'Stock',
    items: [
      { name: 'stock_summary', label: 'Stock summary & valuation' },
      { name: 'stock_movement_summary', label: 'Stock movement' },
      { name: 'low_stock', label: 'Low stock' },
      { name: 'expiring_batches', label: 'Expiring batches' },
    ],
  },
  {
    title: 'Money',
    items: [
      { name: 'receivables', label: 'Receivables (customers owe you)' },
      { name: 'payables', label: 'Payables (you owe suppliers)' },
      { name: 'cash_flow', label: 'Cash & bank flow' },
      { name: 'expense_summary', label: 'Expenses by category' },
      { name: 'profit_estimate', label: 'Profit estimate', hint: 'Management estimate, not an audited P&L' },
      { name: 'trial_balance', label: 'Trial balance' },
    ],
  },
];

export function reportLabel(name: string): string {
  for (const g of REPORT_GROUPS) for (const i of g.items) if (i.name === name) return i.label;
  return name.replace(/_/g, ' ');
}
