import { guessMapping, parseCsv, toCsv } from '../utilities/csv';
import { addDays, formatDate, isValidIsoDate, rangeFor } from '../utilities/dates';
import { formatINR, formatINRShort, formatQty, formatRate, paiseToInput, parseQty, parseRate, parseRupees } from '../utilities/money';

describe('money', () => {
  it('formats with Indian grouping and never uses floats for paise', () => {
    expect(formatINR(1234567890)).toBe('₹1,23,45,678.90');
    expect(formatINR(-5)).toBe('-₹0.05');
    expect(formatINR(100000, { decimals: false })).toBe('₹1,000');
    expect(formatINRShort(12_50_000_00)).toBe('₹12.5L');
    expect(formatINRShort(3_40_00_000_00)).toBe('₹3.4Cr');
  });
  it('parses rupees exactly', () => {
    expect(parseRupees('0.1')).toBe(10);
    expect(parseRupees('1,234.56')).toBe(123456);
    expect(parseRupees('₹ 19.99')).toBe(1999);
    expect(parseRupees('1.234')).toBeNull();
    expect(parseRupees('abc')).toBeNull();
    expect(parseRupees('')).toBeNull();
    // 0.1 + 0.2 style problems cannot happen: values are integers
    expect((parseRupees('0.1') ?? 0) + (parseRupees('0.2') ?? 0)).toBe(30);
  });
  it('round-trips input text', () => {
    for (const p of [0, 5, 50, 100, 12345, 99999999]) expect(parseRupees(paiseToInput(p))).toBe(p);
  });
  it('handles quantities and rates', () => {
    expect(parseQty('1.5')).toBe(1500);
    expect(parseQty('0.001')).toBe(1);
    expect(parseQty('1.0001')).toBeNull();
    expect(formatQty(2500)).toBe('2.5');
    expect(formatQty(-500)).toBe('-0.5');
    expect(parseRate('18')).toBe(1800);
    expect(parseRate('2.5%')).toBe(250);
    expect(parseRate('101')).toBeNull();
    expect(formatRate(250)).toBe('2.5%');
    expect(formatRate(1800)).toBe('18%');
  });
});

describe('dates', () => {
  it('builds dashboard ranges', () => {
    const now = new Date(2026, 2, 15);
    expect(rangeFor('today', now)).toEqual({ from: '2026-03-15', to: '2026-03-15' });
    expect(rangeFor('last7', now)).toEqual({ from: '2026-03-09', to: '2026-03-15' });
    expect(rangeFor('prevMonth', now)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(rangeFor('thisMonth', now).from).toBe('2026-03-01');
  });
  it('validates and formats', () => {
    expect(isValidIsoDate('2028-02-29')).toBe(true);
    expect(isValidIsoDate('2027-02-29')).toBe(false);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(formatDate('2026-12-10')).toBe('10 Dec 2026');
  });
});

describe('csv', () => {
  it('parses quoted fields, newlines and BOM', () => {
    const rows = parseCsv('﻿name,price\r\n"Tulsi, drops",10\n"He said ""hi""\nthere",5\n\n');
    expect(rows).toEqual([['name', 'price'], ['Tulsi, drops', '10'], ['He said "hi"\nthere', '5']]);
  });
  it('guards against formula injection on export', () => {
    const out = toCsv(['a', 'b'], [['=HYPERLINK("x")', -12.5]]);
    expect(out).toContain(`"'=HYPERLINK(""x"")"`);
    expect(out).toContain('-12.5');
  });
  it('guesses column mapping', () => {
    const m = guessMapping(['Item Name', 'MRP', 'GST %', 'HSN Code'], [
      { key: 'name', aliases: ['itemname'] },
      { key: 'gst', aliases: ['gst'] },
      { key: 'hsn', aliases: ['hsncode'] },
      { key: 'sku', aliases: ['sku'] },
    ]);
    expect(m).toEqual({ name: 0, gst: 2, hsn: 3, sku: null });
  });
});
