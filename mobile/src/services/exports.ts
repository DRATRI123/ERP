/** CSV and PDF exports for reports and party statements. */
import { File } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import type { Business, Ledger, Party } from '../models/types';
import { toCsv } from '../utilities/csv';
import { formatDate } from '../utilities/dates';
import { formatINR } from '../utilities/money';
import { cacheFile, safeFileName } from './files';
import { escapeHtml } from './invoiceHtml';

/** Columns whose values are paise and should be shown as rupees. */
const MONEY_HINTS = /(^|_)(total|amount|taxable|tax|cgst|sgst|igst|cess|value|paid|due|bal|balance|debit|credit|credit_limit|revenue|cost|margin|profit|price|collections|purchases|expenses|sales|cash|bank|round_off|opening|closing|inflow|outflow|mrp)$/;
const QTY_HINTS = /(qty|stock|quantity)(_milli)?$/;

export function isMoneyColumn(col: string): boolean {
  return MONEY_HINTS.test(col) && !QTY_HINTS.test(col) && !/(count|documents|invoices|_bp)$/.test(col) && col !== 'oldest_due';
}

export function columnLabel(col: string): string {
  const s = col.replace(/_milli$/, '').replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function cellText(col: string, v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    if (/_milli$/.test(col) || QTY_HINTS.test(col)) {
      const neg = v < 0;
      const a = Math.abs(v);
      const frac = a % 1000;
      return `${neg ? '-' : ''}${Math.floor(a / 1000)}${frac ? `.${frac.toString().padStart(3, '0').replace(/0+$/, '')}` : ''}`;
    }
    if (/_bp$/.test(col)) return `${v / 100}%`;
    if (isMoneyColumn(col)) return formatINR(v, { symbol: false });
    return String(v);
  }
  if (typeof v === 'string' && /date$/.test(col)) return formatDate(v);
  return String(v);
}

async function shareFile(uri: string, mimeType: string, title: string) {
  await Sharing.shareAsync(uri, { mimeType, dialogTitle: title });
}

export async function shareCsv(name: string, rows: Record<string, unknown>[]): Promise<void> {
  const cols = rows.length ? Object.keys(rows[0]) : [];
  // CSV keeps raw values in rupees with two decimals, without grouping, for spreadsheets.
  const body = rows.map((r) =>
    cols.map((c) => {
      const v = r[c];
      if (typeof v === 'number' && isMoneyColumn(c) && !/_milli$/.test(c)) return (v / 100).toFixed(2);
      if (typeof v === 'number' && /_milli$/.test(c)) return (v / 1000).toString();
      return v as string | number | null;
    }),
  );
  const f = cacheFile(`${safeFileName(name)}.csv`);
  if (f.exists) f.delete();
  f.create();
  f.write(toCsv(cols.map(columnLabel), body));
  await shareFile(f.uri, 'text/csv', name);
}

function tableHtml(title: string, subtitle: string, business: Business, cols: string[], rows: Record<string, unknown>[]): string {
  return `<!doctype html><html><head><meta charset="utf-8"/><style>
  body{font-family:-apple-system,Roboto,'Noto Sans',Arial,sans-serif;font-size:10px;color:#111827}
  h1{font-size:16px;margin:0}h2{font-size:11px;color:#5B6475;font-weight:500;margin:2px 0 12px}
  table{width:100%;border-collapse:collapse}th{text-align:left;border-bottom:2px solid #111827;padding:4px;font-size:9px;text-transform:uppercase}
  td{padding:4px;border-bottom:1px solid #E5E7EB}.r{text-align:right}
  @page{size:A4;margin:12mm}
  </style></head><body>
  <h1>${escapeHtml(business.name)} — ${escapeHtml(title)}</h1><h2>${escapeHtml(subtitle)}</h2>
  <table><thead><tr>${cols.map((c) => `<th class="${typeof rows[0]?.[c] === 'number' ? 'r' : ''}">${escapeHtml(columnLabel(c))}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td class="${typeof r[c] === 'number' ? 'r' : ''}">${escapeHtml(cellText(c, r[c]))}</td>`).join('')}</tr>`).join('')}</tbody></table>
  <p style="color:#5B6475;margin-top:12px">Generated ${escapeHtml(formatDate(new Date().toISOString()))} · amounts in ₹</p>
  </body></html>`;
}

export async function sharePdfTable(title: string, subtitle: string, business: Business, rows: Record<string, unknown>[]): Promise<void> {
  const cols = rows.length ? Object.keys(rows[0]) : [];
  const { uri } = await Print.printToFileAsync({ html: tableHtml(title, subtitle, business, cols, rows) });
  const target = cacheFile(`${safeFileName(`${title}-${subtitle}`)}.pdf`);
  if (target.exists) target.delete();
  new File(uri).move(target);
  await shareFile(target.uri, 'application/pdf', title);
}

export function statementRows(ledger: Ledger): Record<string, unknown>[] {
  return [
    { date: '', particulars: 'Opening balance', debit: null, credit: null, balance: ledger.opening },
    ...ledger.rows.map((r) => ({ date: r.date, particulars: r.narration ?? r.source_type, debit: r.debit || null, credit: r.credit || null, balance: r.balance })),
    { date: '', particulars: 'Closing balance', debit: null, credit: null, balance: ledger.closing },
  ];
}

export async function shareStatement(business: Business, party: Party, ledger: Ledger, from: string, to: string, kind: 'pdf' | 'csv') {
  const title = `Statement ${party.name}`;
  const rows = statementRows(ledger);
  if (kind === 'csv') return shareCsv(`${title} ${from} ${to}`, rows);
  return sharePdfTable(title, `${formatDate(from)} to ${formatDate(to)} · positive balance = amount receivable`, business, rows);
}
