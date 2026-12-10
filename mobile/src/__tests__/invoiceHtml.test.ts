import { DEFAULT_INVOICE_PREFS, escapeHtml, renderInvoiceHtml, scriptsNeeded, type InvoicePrefs } from '../services/invoiceHtml';
import { translatedTitle } from '../i18n/invoice';
import { business, invoice } from '../testing/fixtures';

const prefs = (p: Partial<InvoicePrefs> = {}): InvoicePrefs => ({ ...DEFAULT_INVOICE_PREFS, ...p });
const fonts = { gujarati: { regular: 'R1VK', bold: 'R1VC' }, devanagari: { regular: 'REVW', bold: 'REVC' } };

describe('invoice HTML', () => {
  it('prints the stored amounts and escapes user text', () => {
    const html = renderInvoiceHtml(invoice, business, prefs());
    expect(html).toContain('SAM/26-27/0007');
    expect(html).toContain('₹280.00');
    expect(html).toContain('₹180.00'); // balance due
    expect(html).toContain('Rameshbhai &lt;Patel&gt; &amp; Sons');
    expect(html).not.toContain('<Patel>');
    expect(html).toContain('CGST');
    expect(html).toContain('Rupees Two Hundred Eighty Only');
  });

  it('never references the network', () => {
    for (const template of ['modern', 'minimal', 'retail', 'wholesale', 'gst'] as const) {
      for (const paper of ['a4', 'thermal58', 'thermal80'] as const) {
        const html = renderInvoiceHtml(invoice, business, prefs({ template, paper }), { fonts, upiQrSvg: '<svg><rect/></svg>' });
        expect(html).not.toMatch(/https?:\/\//);
        expect(html).not.toMatch(/<script/i);
      }
    }
  });

  it('uses IGST for inter-state supplies', () => {
    const inter = { ...invoice, interstate: true, cgst_total: 0, sgst_total: 0, igst_total: 3000, breakup: [{ ...invoice.breakup[0], cgst: 0, sgst: 0, igst: 3000 }] };
    const html = renderInvoiceHtml(inter, business, prefs({ template: 'gst' }));
    expect(html).toContain('IGST');
    expect(html).not.toContain('>CGST<');
  });

  it('prints in Gujarati and Hindi with embedded fonts only when needed', () => {
    const gu = renderInvoiceHtml(invoice, business, prefs({ language: 'gu' }), { fonts });
    expect(gu).toContain('કર ભરતિયું');
    expect(gu).toContain('Tax Invoice');
    expect(gu).toContain("font-family:'Noto Sans Gujarati'");
    const hi = renderInvoiceHtml({ ...invoice, lines: [invoice.lines[0]] }, business, prefs({ language: 'hi' }), { fonts });
    expect(hi).toContain('कर बीजक');
    expect(hi).toContain("'Noto Sans Devanagari'");
    expect(hi).not.toContain("font-family:'Noto Sans Gujarati'");
    const en = renderInvoiceHtml({ ...invoice, lines: [invoice.lines[0]] }, business, prefs(), { fonts });
    expect(en).not.toContain('@font-face');
  });

  it('detects scripts in item names even for English invoices', () => {
    expect(scriptsNeeded(invoice, business, prefs())).toEqual({ gujarati: true, devanagari: false });
  });

  it('shows the UPI QR only while money is due', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';
    expect(renderInvoiceHtml(invoice, business, prefs(), { upiQrSvg: svg })).toContain('Scan to pay');
    const paid = { ...invoice, amount_paid: 28000, balance_due: 0, payment_status: 'paid' as const };
    expect(renderInvoiceHtml(paid, business, prefs(), { upiQrSvg: svg })).not.toContain('Scan to pay');
  });

  it('rejects unsafe images and SVG', () => {
    const html = renderInvoiceHtml(invoice, business, prefs(), {
      logo: 'javascript:alert(1)',
      signature: 'https://evil.example/x.png',
      upiQrSvg: '<svg onload="alert(1)"></svg>',
    });
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('evil.example');
    expect(html).not.toContain('onload');
  });

  it('marks cancelled documents', () => {
    const html = renderInvoiceHtml({ ...invoice, status: 'cancelled' }, business, prefs({ language: 'hi' }));
    expect(html).toContain('रद्द');
  });

  it('escapes all HTML special characters', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  });

  it('translates every title the engine prints', () => {
    // Mirrors the titles in rust-core/src/billing/doctypes.rs (and "Bill of Supply").
    const titles = [
      'Tax Invoice', 'Bill of Supply', 'Credit Note (Sales Return)', 'Estimate', 'Quotation', 'Proforma Invoice',
      'Delivery Challan', 'Purchase Bill', 'Debit Note (Purchase Return)', 'Purchase Order',
    ];
    for (const t of titles) {
      expect(translatedTitle(t, 'hi')).toBeTruthy();
      expect(translatedTitle(t, 'gu')).toBeTruthy();
      expect(translatedTitle(t, 'en')).toBeNull();
    }
  });
});
