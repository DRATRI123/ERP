/**
 * Display and input helpers. All arithmetic on money happens in the Rust engine with integer
 * paise; these functions only convert between text and integers, without floating point.
 */
import type { Bp, Milli, Paise } from '../models/types';

function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  let head = digits.slice(0, -3);
  const parts: string[] = [];
  while (head.length > 2) {
    parts.unshift(head.slice(-2));
    head = head.slice(0, -2);
  }
  if (head) parts.unshift(head);
  return `${parts.join(',')},${last3}`;
}

/** 12345678 → "₹1,23,456.78" */
export function formatINR(paise: Paise, opts: { symbol?: boolean; decimals?: boolean } = {}): string {
  const { symbol = true, decimals = true } = opts;
  const neg = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100).toString();
  const p = (abs % 100).toString().padStart(2, '0');
  const body = groupIndian(rupees) + (decimals ? `.${p}` : '');
  return `${neg ? '-' : ''}${symbol ? '₹' : ''}${body}`;
}

/** Compact for charts and tiles: ₹1.2L, ₹3.4Cr, ₹950 */
export function formatINRShort(paise: Paise): string {
  const rupees = Math.round(paise / 100);
  const abs = Math.abs(rupees);
  const sign = rupees < 0 ? '-' : '';
  if (abs >= 1_00_00_000) return `${sign}₹${trim1(abs / 1_00_00_000)}Cr`;
  if (abs >= 1_00_000) return `${sign}₹${trim1(abs / 1_00_000)}L`;
  if (abs >= 1_000) return `${sign}₹${trim1(abs / 1_000)}K`;
  return `${sign}₹${abs}`;
}

function trim1(n: number): string {
  const s = n.toFixed(1);
  return s.endsWith('.0') ? s.slice(0, -2) : s;
}

/** Parse "1,234.5" / "₹10" into paise; null when invalid or more than 2 decimals. */
export function parseRupees(text: string): Paise | null {
  const t = text.replace(/[,₹\s]/g, '');
  if (!t) return null;
  const m = /^(-)?(\d*)(?:\.(\d{0,2}))?$/.exec(t);
  if (!m || (m[2] === '' && (m[3] === undefined || m[3] === ''))) return null;
  const whole = m[2] ? parseInt(m[2], 10) : 0;
  const frac = m[3] ? parseInt(m[3].padEnd(2, '0'), 10) : 0;
  const v = whole * 100 + frac;
  if (!Number.isSafeInteger(v)) return null;
  return m[1] ? -v : v;
}

/** Paise → editable text without grouping: 12345 → "123.45", 1000 → "10" */
export function paiseToInput(paise: Paise | null | undefined): string {
  if (paise === null || paise === undefined) return '';
  const neg = paise < 0;
  const abs = Math.abs(paise);
  const r = Math.floor(abs / 100);
  const p = abs % 100;
  return `${neg ? '-' : ''}${r}${p ? `.${p.toString().padStart(2, '0').replace(/0$/, '')}` : ''}`;
}

/** Quantity text → milli-units (up to 3 decimals). */
export function parseQty(text: string): Milli | null {
  const t = text.replace(/[,\s]/g, '');
  const m = /^(\d*)(?:\.(\d{0,3}))?$/.exec(t);
  if (!t || !m || (m[1] === '' && !m[2])) return null;
  const v = (m[1] ? parseInt(m[1], 10) : 0) * 1000 + (m[2] ? parseInt(m[2].padEnd(3, '0'), 10) : 0);
  return Number.isSafeInteger(v) ? v : null;
}

export function formatQty(milli: Milli): string {
  const neg = milli < 0;
  const abs = Math.abs(milli);
  const whole = Math.floor(abs / 1000);
  const frac = abs % 1000;
  const s = frac ? `${whole}.${frac.toString().padStart(3, '0').replace(/0+$/, '')}` : `${whole}`;
  return neg ? `-${s}` : s;
}

/** Basis points → "18%", "2.5%" */
export function formatRate(bp: Bp): string {
  const whole = Math.floor(bp / 100);
  const frac = bp % 100;
  return frac ? `${whole}.${frac.toString().padStart(2, '0').replace(/0$/, '')}%` : `${whole}%`;
}

/** "18" / "2.5" → basis points */
export function parseRate(text: string): Bp | null {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim().replace('%', ''));
  if (!m) return null;
  const v = parseInt(m[1], 10) * 100 + (m[2] ? parseInt(m[2].padEnd(2, '0'), 10) : 0);
  return v <= 10000 ? v : null;
}
