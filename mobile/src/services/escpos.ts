/**
 * ESC/POS print jobs for Bluetooth thermal printers (58 mm and 80 mm).
 *
 * Pure: lays out a stored document, never computes amounts. English lines are sent as printer
 * text (fast and sharp). Thermal code pages have no Gujarati, Hindi or ₹ glyphs, so ₹ is
 * printed as "Rs." and any line holding other non-ASCII text becomes a `text` segment that the
 * native module draws with Android's own fonts and sends as a bitmap.
 */
import type { BillDocument, Business } from '../models/types';
import { formatINR, formatQty } from '../utilities/money';

export type ThermalWidth = 'thermal58' | 'thermal80';

export interface ReceiptOptions {
  width: ThermalWidth;
  /** UPI payment link to print as a QR code (printers without QR support skip it). */
  upiLink?: string | null;
  footer?: string;
  /** Send a paper cut at the end (printers without a cutter ignore it). */
  cut?: boolean;
}

type Align = 'left' | 'center' | 'right';

/** Raw printer bytes (base64), or a line the phone draws as an image. */
export type Segment =
  | { kind: 'bytes'; data: string }
  | { kind: 'text'; text: string; right?: string; align: Align; bold: boolean; big: boolean };

export interface PrintJob {
  /** Printable dots across the paper: 384 for 58 mm, 576 for 80 mm. */
  dots: number;
  segments: Segment[];
}

const ESC = 0x1b;
const GS = 0x1d;

export const COLUMNS: Record<ThermalWidth, number> = { thermal58: 32, thermal80: 48 };
export const DOTS: Record<ThermalWidth, number> = { thermal58: 384, thermal80: 576 };

/** Money without the ₹ glyph, which thermal code pages lack. */
export function rs(paise: number): string {
  return formatINR(paise, { symbol: false });
}

/** True when the printer's own font can print the text. */
export function isPlain(s: string): boolean {
  return /^[\x20-\x7e\n]*$/.test(s.replace(/₹/g, 'Rs.'));
}

/** Left and right text on one line; the left side is cut to fit. */
export function twoCol(left: string, right: string, width: number): string {
  const room = width - right.length - 1;
  if (room < 1) return `${left}\n${right.padStart(width)}`;
  const l = left.length > room ? left.slice(0, room) : left;
  return l + ' '.repeat(width - l.length - right.length) + right;
}

/** Word-wrap to the paper width; long words are split. */
export function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      let w = word;
      while (w.length > width) {
        if (line) {
          out.push(line);
          line = '';
        }
        out.push(w.slice(0, width));
        w = w.slice(width);
      }
      if (!line) line = w;
      else if (line.length + 1 + w.length <= width) line += ` ${w}`;
      else {
        out.push(line);
        line = w;
      }
    }
    out.push(line);
  }
  return out;
}

class Builder {
  private segments: Segment[] = [];
  private bytes: number[] = [];
  private state = { align: 'left' as Align, bold: false, big: false };

  constructor(readonly width: number) {}

  raw(...b: number[]) {
    this.bytes.push(...b);
    return this;
  }

  private flush() {
    if (this.bytes.length) this.segments.push({ kind: 'bytes', data: toBase64(Uint8Array.from(this.bytes)) });
    this.bytes = [];
  }

  private image(text: string, right?: string) {
    this.flush();
    this.segments.push({ kind: 'text', text, ...(right ? { right } : {}), ...this.state });
  }

  /** One printed line; Gujarati/Hindi lines are drawn by the phone. */
  line(s = '') {
    if (!isPlain(s)) {
      this.image(s);
      return this;
    }
    for (const ch of s.replace(/₹/g, 'Rs.')) this.bytes.push(ch.charCodeAt(0));
    return this.raw(0x0a);
  }

  /** A paragraph wrapped to the paper (the phone wraps Gujarati/Hindi itself). */
  para(s: string, width = this.width) {
    if (!s) return this;
    if (!isPlain(s)) return this.line(s);
    for (const l of wrap(s, width)) this.line(l);
    return this;
  }

  /** Text on the left, amount on the right. */
  row(left: string, right: string) {
    if (!isPlain(left)) {
      this.image(left, right);
      return this;
    }
    return this.line(twoCol(left, right, this.width));
  }

  align(a: Align) {
    this.state.align = a;
    return this.raw(ESC, 0x61, a === 'left' ? 0 : a === 'center' ? 1 : 2);
  }

  bold(on: boolean) {
    this.state.bold = on;
    return this.raw(ESC, 0x45, on ? 1 : 0);
  }

  /** Double width and height for the shop name. */
  big(on: boolean) {
    this.state.big = on;
    return this.raw(GS, 0x21, on ? 0x11 : 0x00);
  }

  /** QR code (GS ( k model 2); printers without QR support print nothing for it. */
  qr(data: string, moduleSize: number) {
    const bytes = Array.from(new TextEncoder().encode(data));
    const len = bytes.length + 3;
    return this.raw(GS, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0x00) // model 2
      .raw(GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, moduleSize) // module size
      .raw(GS, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31) // error correction M
      .raw(GS, 0x28, 0x6b, len & 0xff, len >> 8, 0x31, 0x50, 0x30, ...bytes) // store
      .raw(GS, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30); // print
  }

  build(dots: number): PrintJob {
    this.flush();
    return { dots, segments: this.segments };
  }
}

/** Receipt for a saved document, laid out for the paper width. */
export function buildReceipt(doc: BillDocument, business: Business, opts: ReceiptOptions): PrintJob {
  const w = COLUMNS[opts.width];
  const rule = '-'.repeat(w);
  const p = new Builder(w);
  p.raw(ESC, 0x40); // reset
  p.align('center').bold(true).big(true);
  p.para(business.name, Math.floor(w / 2));
  p.big(false).bold(false);
  p.para([business.address, business.city, business.pincode].filter(Boolean).join(', '));
  if (business.phone) p.line(`Ph: ${business.phone}`);
  if (business.gstin) p.line(`GSTIN: ${business.gstin}`);
  p.line(rule).bold(true).line(doc.title.toUpperCase()).bold(false);
  if (doc.status === 'cancelled') p.bold(true).line('*** CANCELLED ***').bold(false);

  p.align('left');
  p.row(`No: ${doc.number}`, doc.doc_date);
  if (doc.party_name) p.para(`To: ${doc.party_name}`);
  if (doc.party_phone) p.line(`Ph: ${doc.party_phone}`);
  if (doc.party_gstin) p.line(`GSTIN: ${doc.party_gstin}`);
  p.line(rule);
  p.bold(true).row('Item', 'Amount').bold(false);
  for (const l of doc.lines) {
    p.para(l.description);
    const qty = l.is_charge ? '' : `${formatQty(l.qty)} ${l.unit} x ${rs(l.unit_price)}`;
    p.row(`  ${qty}`, rs(l.total));
  }
  p.line(rule);
  p.row('Subtotal', rs(doc.gross_total));
  if (doc.discount_total) p.row('Discount', `-${rs(doc.discount_total)}`);
  if (doc.tax_mode === 'gst') {
    p.row('Taxable value', rs(doc.taxable_total));
    if (doc.igst_total) p.row('IGST', rs(doc.igst_total));
    if (doc.cgst_total) p.row('CGST', rs(doc.cgst_total));
    if (doc.sgst_total) p.row(doc.sgst_label, rs(doc.sgst_total));
  }
  if (doc.cess_total) p.row('Cess', rs(doc.cess_total));
  if (doc.round_off) p.row('Round off', rs(doc.round_off));
  p.bold(true).row('TOTAL', `Rs.${rs(doc.grand_total)}`).bold(false);
  if (doc.payment_status !== 'n/a' && doc.status === 'final') {
    if (doc.amount_paid) p.row('Paid', rs(doc.amount_paid));
    if (doc.balance_due) p.bold(true).row('Balance due', rs(doc.balance_due)).bold(false);
  }
  p.para(doc.amount_in_words);

  if (opts.upiLink && business.upi_id && doc.balance_due > 0 && doc.status === 'final') {
    p.line(rule).align('center').line('Scan to pay (UPI)');
    p.qr(opts.upiLink, opts.width === 'thermal58' ? 5 : 6).line();
    p.line(`UPI: ${business.upi_id}`).line(`Rs.${rs(doc.balance_due)}`);
  }
  p.align('center').line(rule);
  p.para(opts.footer || 'Thank you!');
  p.raw(ESC, 0x64, 4); // feed 4 lines past the tear bar
  if (opts.cut !== false) p.raw(GS, 0x56, 0x42, 0x00); // partial cut
  return p.build(DOTS[opts.width]);
}

/** A short page to check the printer, its width and its QR support. */
export function buildTestPage(width: ThermalWidth): PrintJob {
  const w = COLUMNS[width];
  const p = new Builder(w);
  p.raw(ESC, 0x40).align('center').bold(true).big(true).line('TEST').big(false).bold(false);
  p.line('-'.repeat(w)).align('left');
  p.line('1234567890'.repeat(Math.ceil(w / 10)).slice(0, w));
  p.row('Left', 'Right');
  p.row('Amount', `Rs.${rs(123456)}`);
  p.line('ગુજરાતી લખાણ · हिन्दी पाठ');
  p.align('center').line('QR below if supported:').qr('TEST', 5).line();
  p.raw(ESC, 0x64, 4).raw(GS, 0x56, 0x42, 0x00);
  return p.build(DOTS[width]);
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Base64 for passing bytes to the native module. */
export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    out += b === undefined ? '=' : B64[(n >> 6) & 63]!;
    out += c === undefined ? '=' : B64[n & 63]!;
  }
  return out;
}
