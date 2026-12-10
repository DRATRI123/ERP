import { buildReceipt, buildTestPage, COLUMNS, isPlain, toBase64, twoCol, wrap, type PrintJob } from '../services/escpos';
import { business, invoice } from '../testing/fixtures';

/** The raw printer bytes of a job as a string (image segments left out). */
const text = (j: PrintJob) =>
  j.segments.map((s) => (s.kind === 'bytes' ? Buffer.from(s.data, 'base64').toString('latin1') : '')).join('');
const images = (j: PrintJob) => j.segments.flatMap((s) => (s.kind === 'text' ? [s] : []));
const lines = (j: PrintJob) => text(j).split('\n');
const has = (j: PrintJob, seq: number[]) => text(j).includes(String.fromCharCode(...seq));
const QR_PRINT = [0x1d, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30];
const CUT = [0x1d, 0x56, 0x42, 0x00];

describe('ESC/POS receipts', () => {
  it('lays out columns to the paper width', () => {
    expect(twoCol('Total', '280.00', 32)).toHaveLength(32);
    expect(twoCol('A very long product name that will not fit', '1,23,456.00', 32)).toMatch(/ 1,23,456\.00$/);
    expect(twoCol('A very long product name that will not fit', '1,23,456.00', 32)).toHaveLength(32);
    expect(wrap('one two three four', 9)).toEqual(['one two', 'three', 'four']);
    expect(wrap('abcdefghijkl', 5)).toEqual(['abcde', 'fghij', 'kl']);
  });

  it('prints the stored amounts and nothing wider than the paper', () => {
    for (const width of ['thermal58', 'thermal80'] as const) {
      const r = buildReceipt(invoice, business, { width });
      expect(r.dots).toBe(width === 'thermal58' ? 384 : 576);
      const t = text(r);
      expect(t).toContain(invoice.number);
      expect(t).toContain('Rs.280.00');
      expect(t).toContain('Balance due');
      expect(t).toContain('180.00');
      expect(t).toContain('Rameshbhai <Patel> & Sons');
      expect(t).not.toMatch(/[^\x00-\x7f]/);
      for (const l of lines(r)) {
        // strip control sequences before measuring
        const visible = l.replace(/[\x00-\x1f][\s\S]{0,2}/g, '');
        expect(visible.length).toBeLessThanOrEqual(COLUMNS[width]);
      }
    }
  });

  it('sends Gujarati and Hindi lines as images drawn by the phone, with the amount alongside', () => {
    const r = buildReceipt({ ...invoice, party_name: 'રમેશભાઈ' }, business, { width: 'thermal58' });
    const imgs = images(r);
    expect(imgs.map((i) => i.text)).toContain('To: રમેશભાઈ');
    // the fixture's Gujarati item name is drawn, and stays in order between printer-text segments
    const item = invoice.lines.find((l) => !isPlain(l.description))!;
    expect(imgs.map((i) => i.text)).toContain(item.description);
    expect(r.segments[0]!.kind).toBe('bytes');
    expect(isPlain('Rs. 10 ₹')).toBe(true);
    expect(isPlain('हिन्दी')).toBe(false);
    const hindiRow = buildReceipt({ ...invoice, sgst_label: 'एसजीएसटी' }, business, { width: 'thermal80' });
    const row = images(hindiRow).find((i) => i.text === 'एसजीएसटी');
    expect(row?.right).toBe('15.00');
    expect(images(buildTestPage('thermal58')).length).toBe(1);
  });

  it('adds the UPI QR only when something is due, and cuts unless told not to', () => {
    const link = 'upi://pay?pa=shop@upi&am=180.00';
    const withQr = buildReceipt(invoice, business, { width: 'thermal80', upiLink: link });
    expect(has(withQr, QR_PRINT)).toBe(true);
    expect(text(withQr)).toContain(link);
    const paid = buildReceipt({ ...invoice, balance_due: 0, amount_paid: invoice.grand_total, payment_status: 'paid' }, business, { width: 'thermal80', upiLink: link });
    expect(has(paid, QR_PRINT)).toBe(false);
    expect(has(withQr, CUT)).toBe(true);
    expect(has(buildReceipt(invoice, business, { width: 'thermal58', cut: false }), CUT)).toBe(false);
    expect(text(buildTestPage('thermal58'))).toContain('TEST');
  });

  it('marks cancelled documents', () => {
    expect(text(buildReceipt({ ...invoice, status: 'cancelled', payment_status: 'cancelled' }, business, { width: 'thermal58' }))).toContain('CANCELLED');
  });

  it('encodes base64 exactly', () => {
    for (const s of ['', 'a', 'ab', 'abc', 'abcd', 'Thermal receipt \x1b@\x1dV']) {
      const bytes = Uint8Array.from(s, (c) => c.charCodeAt(0));
      expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    }
    const all = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(toBase64(all)).toBe(Buffer.from(all).toString('base64'));
  });
});
