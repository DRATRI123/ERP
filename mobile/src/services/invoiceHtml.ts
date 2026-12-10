/**
 * Invoice HTML for printing and PDF. A pure function of the stored document, the business and
 * the print preferences: it does no I/O and no arithmetic on money — every amount printed is a
 * value the engine computed and stored. That keeps the PDF identical to the books.
 */
import type { BillDocument, Business, DocumentLine } from '../models/types';
import { INVOICE_LABELS, translatedTitle, type InvoiceLang } from '../i18n/invoice';
import { formatDate } from '../utilities/dates';
import { formatINR, formatQty, formatRate } from '../utilities/money';

export type InvoiceTemplate = 'modern' | 'minimal' | 'retail' | 'wholesale' | 'gst';
export type PaperSize = 'a4' | 'thermal58' | 'thermal80';

export interface InvoicePrefs {
  template: InvoiceTemplate;
  paper: PaperSize;
  language: InvoiceLang;
  /** Accent colour as #RRGGBB */
  accent: string;
  showUpiQr: boolean;
  showSignature: boolean;
  footer: string;
  /** Path of the signature image inside the app's storage */
  signaturePath: string | null;
}

export const DEFAULT_INVOICE_PREFS: InvoicePrefs = {
  template: 'modern',
  paper: 'a4',
  language: 'en',
  accent: '#1F5EFF',
  showUpiQr: true,
  showSignature: true,
  footer: '',
  signaturePath: null,
};

export const TEMPLATE_NAMES: Record<InvoiceTemplate, string> = {
  modern: 'Modern',
  minimal: 'Minimal',
  retail: 'Retail',
  wholesale: 'Wholesale',
  gst: 'GST detailed',
};

export const PAPER_NAMES: Record<PaperSize, string> = { a4: 'A4', thermal58: '58 mm roll', thermal80: '80 mm roll' };

export interface InvoiceAssets {
  /** data: URI of the business logo */
  logo?: string | null;
  /** data: URI of the signature image */
  signature?: string | null;
  /** SVG markup of the UPI QR code (from the engine) */
  upiQrSvg?: string | null;
  /** base64 TTF data keyed by family name; only embedded when the text needs them */
  fonts?: { gujarati?: { regular: string; bold: string } | null; devanagari?: { regular: string; bold: string } | null };
}

const GUJARATI = /[઀-૿]/;
const DEVANAGARI = /[ऀ-ॿ]/;

export function escapeHtml(s: string | null | undefined): string {
  if (!s) return '';
  return s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
}

function safeColor(c: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(c) ? c : DEFAULT_INVOICE_PREFS.accent;
}

/** Accept only image data URIs, so nothing in the HTML can reach the network. */
function safeImage(uri: string | null | undefined): string | null {
  return uri && /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(uri) ? uri : null;
}

/** Keep only the SVG the engine produced: no scripts, no external references. */
function safeSvg(svg: string | null | undefined): string | null {
  if (!svg || !svg.trimStart().startsWith('<') || /<script|on\w+\s*=|href\s*=|url\(/i.test(svg)) return null;
  return svg.replace(/<\?xml[^>]*\?>/, '');
}

const money = (p: number) => formatINR(p);
const plain = (p: number) => formatINR(p, { symbol: false });

interface Column {
  head: string;
  cell: (l: DocumentLine, i: number) => string;
  align?: 'right' | 'center';
  width?: string;
}

function columnsFor(template: InvoiceTemplate, doc: BillDocument, L: (typeof INVOICE_LABELS)['en']): Column[] {
  const gst = doc.tax_mode === 'gst';
  const sn: Column = { head: '#', cell: (_l, i) => String(i + 1), align: 'center', width: '4%' };
  const item: Column = {
    head: L.item,
    cell: (l) =>
      `<div class="name">${escapeHtml(l.description)}</div>` +
      (l.batch_no || l.expiry_date
        ? `<div class="sub">${l.batch_no ? `Batch ${escapeHtml(l.batch_no)}` : ''}${l.batch_no && l.expiry_date ? ' · ' : ''}${l.expiry_date ? `Exp ${escapeHtml(formatDate(l.expiry_date))}` : ''}</div>`
        : ''),
  };
  const hsn: Column = { head: L.hsn, cell: (l) => escapeHtml(l.hsn_sac ?? ''), align: 'center' };
  const qty: Column = { head: L.qty, cell: (l) => `${formatQty(l.qty)} ${escapeHtml(l.unit)}`, align: 'right' };
  const rate: Column = { head: L.rate, cell: (l) => plain(l.unit_price), align: 'right' };
  const disc: Column = { head: L.discount, cell: (l) => (l.discount ? plain(l.discount) : '–'), align: 'right' };
  const taxable: Column = { head: L.taxable, cell: (l) => plain(l.taxable), align: 'right' };
  const gstRate: Column = { head: L.gstRate, cell: (l) => formatRate(l.gst_rate_bp), align: 'right' };
  const amount: Column = { head: L.amount, cell: (l) => plain(l.total), align: 'right' };
  const anyDiscount = doc.lines.some((l) => l.discount > 0);
  const anyHsn = doc.lines.some((l) => !!l.hsn_sac);

  switch (template) {
    case 'retail':
      return [item, qty, rate, ...(anyDiscount ? [disc] : []), amount];
    case 'wholesale':
      return [sn, item, ...(anyHsn ? [hsn] : []), qty, rate, ...(anyDiscount ? [disc] : []), ...(gst ? [taxable, gstRate] : []), amount];
    case 'gst': {
      if (!gst) return [sn, item, ...(anyHsn ? [hsn] : []), qty, rate, ...(anyDiscount ? [disc] : []), amount];
      const taxCols: Column[] = doc.interstate
        ? [{ head: 'IGST', cell: (l) => plain(l.igst), align: 'right' }]
        : [
            { head: 'CGST', cell: (l) => plain(l.cgst), align: 'right' },
            { head: doc.sgst_label, cell: (l) => plain(l.sgst), align: 'right' },
          ];
      const cess: Column[] = doc.cess_total ? [{ head: 'Cess', cell: (l) => plain(l.cess), align: 'right' }] : [];
      return [sn, item, hsn, qty, rate, ...(anyDiscount ? [disc] : []), taxable, gstRate, ...taxCols, ...cess, amount];
    }
    default:
      return [sn, item, ...(anyHsn ? [hsn] : []), qty, rate, ...(anyDiscount ? [disc] : []), ...(gst ? [gstRate] : []), amount];
  }
}

function fontFaces(text: string, assets: InvoiceAssets): { css: string; families: string[] } {
  const faces: string[] = [];
  const families: string[] = [];
  const add = (family: string, f?: { regular: string; bold: string } | null) => {
    if (!f) return;
    families.push(`'${family}'`);
    faces.push(
      `@font-face{font-family:'${family}';font-weight:400;src:url(data:font/ttf;base64,${f.regular}) format('truetype');}`,
      `@font-face{font-family:'${family}';font-weight:700;src:url(data:font/ttf;base64,${f.bold}) format('truetype');}`,
    );
  };
  if (GUJARATI.test(text)) add('Noto Sans Gujarati', assets.fonts?.gujarati);
  if (DEVANAGARI.test(text)) add('Noto Sans Devanagari', assets.fonts?.devanagari);
  return { css: faces.join('\n'), families };
}

/** Which scripts the document needs, so the caller loads only those fonts. */
export function scriptsNeeded(doc: BillDocument, business: Business, prefs: InvoicePrefs): { gujarati: boolean; devanagari: boolean } {
  const text = [doc.party_name, doc.party_address, doc.notes, doc.terms, business.name, business.address, business.terms, prefs.footer, ...doc.lines.map((l) => l.description)].join(' ');
  return {
    gujarati: prefs.language === 'gu' || GUJARATI.test(text),
    devanagari: prefs.language === 'hi' || DEVANAGARI.test(text),
  };
}

export function renderInvoiceHtml(doc: BillDocument, business: Business, prefs: InvoicePrefs, assets: InvoiceAssets = {}): string {
  return prefs.paper === 'a4' ? renderA4(doc, business, prefs, assets) : renderThermal(doc, business, prefs, assets);
}

function businessBlock(b: Business, L: (typeof INVOICE_LABELS)['en']): string {
  const lines = [
    [b.address, b.city, b.pincode].filter(Boolean).join(', '),
    b.phone ? `${L.phone}: ${b.phone}` : '',
    b.email ?? '',
    b.gstin ? `GSTIN: ${b.gstin}` : '',
  ].filter(Boolean);
  return lines.map((l) => `<div>${escapeHtml(l)}</div>`).join('');
}

function titleHtml(doc: BillDocument, lang: InvoiceLang): string {
  const tr = translatedTitle(doc.title, lang);
  return tr ? `${escapeHtml(tr)} <span class="title-en">${escapeHtml(doc.title)}</span>` : escapeHtml(doc.title);
}

function totalsRows(doc: BillDocument, L: (typeof INVOICE_LABELS)['en']): string {
  const rows: [string, string, string?][] = [];
  rows.push([L.subtotal, money(doc.gross_total)]);
  if (doc.discount_total) rows.push([L.discount, `-${money(doc.discount_total)}`]);
  if (doc.charges_total) rows.push([L.charges, money(doc.charges_total)]);
  if (doc.tax_mode === 'gst') {
    if (doc.interstate) rows.push(['IGST', money(doc.igst_total)]);
    else {
      rows.push(['CGST', money(doc.cgst_total)]);
      rows.push([doc.sgst_label, money(doc.sgst_total)]);
    }
    if (doc.cess_total) rows.push(['Cess', money(doc.cess_total)]);
  }
  if (doc.round_off) rows.push([L.roundOff, `${doc.round_off > 0 ? '+' : ''}${money(doc.round_off)}`]);
  rows.push([L.grandTotal, money(doc.grand_total), 'grand']);
  const showPayment = doc.payment_status !== 'n/a' && doc.status !== 'cancelled';
  if (showPayment && doc.amount_paid) rows.push([L.paid, money(doc.amount_paid)]);
  if (showPayment && doc.balance_due) rows.push([L.balanceDue, money(doc.balance_due), 'due']);
  return rows.map(([k, v, cls]) => `<tr class="${cls ?? ''}"><td>${escapeHtml(k)}</td><td class="r">${escapeHtml(v)}</td></tr>`).join('');
}

function taxSummary(doc: BillDocument, L: (typeof INVOICE_LABELS)['en']): string {
  if (doc.tax_mode !== 'gst' || doc.breakup.length === 0) return '';
  const head = doc.interstate ? '<th class="r">IGST</th>' : `<th class="r">CGST</th><th class="r">${escapeHtml(doc.sgst_label)}</th>`;
  const cess = doc.cess_total ? '<th class="r">Cess</th>' : '';
  const body = doc.breakup
    .map(
      (b) =>
        `<tr><td>${formatRate(b.rate_bp)}</td><td class="r">${plain(b.taxable)}</td>${
          doc.interstate ? `<td class="r">${plain(b.igst)}</td>` : `<td class="r">${plain(b.cgst)}</td><td class="r">${plain(b.sgst)}</td>`
        }${doc.cess_total ? `<td class="r">${plain(b.cess)}</td>` : ''}</tr>`,
    )
    .join('');
  return `<div class="section-title">${escapeHtml(L.taxSummary)}</div>
  <table class="grid small"><thead><tr><th>${escapeHtml(L.gstRate)}</th><th class="r">${escapeHtml(L.taxable)}</th>${head}${cess}</tr></thead><tbody>${body}</tbody></table>`;
}

function baseCss(accent: string, families: string[], template: InvoiceTemplate): string {
  const stack = ["-apple-system", "'Segoe UI'", 'Roboto', "'Noto Sans'", ...families, 'Arial', 'sans-serif'].join(',');
  const minimal = template === 'minimal';
  return `
  *{box-sizing:border-box}
  body{font-family:${stack};color:#111827;font-size:11px;margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .r{text-align:right}.c{text-align:center}
  .muted{color:#5B6475}
  table{width:100%;border-collapse:collapse}
  .grid th{font-weight:700;text-align:left;padding:6px;border-bottom:${minimal ? '1px solid #111' : `2px solid ${accent}`};font-size:10px;text-transform:uppercase;letter-spacing:.3px;color:${minimal ? '#111' : '#374151'}}
  .grid td{padding:6px;border-bottom:1px solid #E5E7EB;vertical-align:top}
  .grid th.r,.grid td.r{text-align:right}.grid th.c,.grid td.c{text-align:center}
  .grid.small td,.grid.small th{padding:4px 6px;font-size:10px}
  .name{font-weight:600}.sub{color:#5B6475;font-size:9.5px;margin-top:2px}
  .title-en{font-size:.6em;color:#5B6475;font-weight:600;margin-left:4px}
  .section-title{font-weight:700;margin:14px 0 6px;font-size:11px}
  .totals td{padding:4px 6px}
  .totals tr.grand td{font-size:14px;font-weight:700;border-top:1px solid #111827;padding-top:8px}
  .totals tr.due td{font-weight:700;color:#C8322B}
  .stamp{position:fixed;top:40%;left:20%;font-size:72px;color:rgba(200,50,43,.18);transform:rotate(-24deg);font-weight:800;letter-spacing:6px}
  `;
}

function renderA4(doc: BillDocument, b: Business, prefs: InvoicePrefs, assets: InvoiceAssets): string {
  const L = INVOICE_LABELS[prefs.language];
  const accent = safeColor(prefs.accent);
  const cols = columnsFor(prefs.template, doc, L);
  const logo = safeImage(assets.logo);
  const signature = prefs.showSignature ? safeImage(assets.signature) : null;
  const qr = prefs.showUpiQr && doc.balance_due > 0 && doc.status === 'final' ? safeSvg(assets.upiQrSvg) : null;
  const allText = JSON.stringify(doc) + JSON.stringify(b) + prefs.footer + Object.values(L).join('');
  const fonts = fontFaces(allText, assets);
  const modern = prefs.template === 'modern';
  const minimal = prefs.template === 'minimal';

  const header = `
  <div class="head ${modern ? 'band' : ''}">
    <div class="biz">
      ${logo ? `<img class="logo" src="${logo}"/>` : ''}
      <div>
        <div class="biz-name">${escapeHtml(b.name)}</div>
        <div class="biz-lines">${businessBlock(b, L)}</div>
      </div>
    </div>
    <div class="doc-meta">
      <div class="doc-title">${titleHtml(doc, prefs.language)}</div>
      ${prefs.template === 'gst' && doc.doc_type === 'sales_invoice' ? `<div class="muted small">${escapeHtml(L.original)}</div>` : ''}
      <table class="meta">
        <tr><td>${escapeHtml(L.number)}</td><td class="r"><b>${escapeHtml(doc.number)}</b></td></tr>
        <tr><td>${escapeHtml(L.date)}</td><td class="r">${escapeHtml(formatDate(doc.doc_date))}</td></tr>
        ${doc.due_date ? `<tr><td>${escapeHtml(L.dueDate)}</td><td class="r">${escapeHtml(formatDate(doc.due_date))}</td></tr>` : ''}
      </table>
    </div>
  </div>`;

  const party = `
  <div class="parties">
    <div class="box">
      <div class="label">${escapeHtml(L.billTo)}</div>
      <div class="pname">${escapeHtml(doc.party_name)}</div>
      ${doc.party_address ? `<div>${escapeHtml(doc.party_address)}</div>` : ''}
      ${doc.party_phone ? `<div>${escapeHtml(L.phone)}: ${escapeHtml(doc.party_phone)}</div>` : ''}
      ${doc.party_gstin ? `<div>GSTIN: ${escapeHtml(doc.party_gstin)}</div>` : ''}
    </div>
    ${
      doc.tax_mode === 'gst' && doc.place_of_supply
        ? `<div class="box"><div class="label">${escapeHtml(L.placeOfSupply)}</div><div class="pname">${escapeHtml(doc.place_of_supply_name ?? '')} (${escapeHtml(doc.place_of_supply)})</div>
           ${doc.supplier_invoice_no ? `<div>Supplier bill: ${escapeHtml(doc.supplier_invoice_no)}</div>` : ''}</div>`
        : ''
    }
  </div>`;

  const itemLines = doc.lines.filter((l) => !l.is_charge);
  const table = `
  <table class="grid items">
    <thead><tr>${cols.map((c) => `<th class="${c.align === 'right' ? 'r' : c.align === 'center' ? 'c' : ''}"${c.width ? ` style="width:${c.width}"` : ''}>${escapeHtml(c.head)}</th>`).join('')}</tr></thead>
    <tbody>${itemLines
      .map((l, i) => `<tr>${cols.map((c) => `<td class="${c.align === 'right' ? 'r' : c.align === 'center' ? 'c' : ''}">${c.cell(l, i)}</td>`).join('')}</tr>`)
      .join('')}</tbody>
  </table>`;

  const charges = doc.lines.filter((l) => l.is_charge);
  const chargesHtml = charges.length
    ? `<table class="grid small" style="margin-top:6px"><tbody>${charges
        .map((l) => `<tr><td>${escapeHtml(l.description)}${l.gst_rate_bp ? ` (${formatRate(l.gst_rate_bp)})` : ''}</td><td class="r">${plain(l.total)}</td></tr>`)
        .join('')}</tbody></table>`
    : '';

  const bottom = `
  <div class="bottom">
    <div class="left">
      <div class="label">${escapeHtml(L.amountInWords)}</div>
      <div class="words">${escapeHtml(doc.amount_in_words)}</div>
      ${prefs.template === 'gst' || prefs.template === 'wholesale' ? taxSummary(doc, L) : ''}
      ${qr ? `<div class="qr"><div class="qr-img">${qr}</div><div><b>${escapeHtml(L.scanToPay)}</b><div class="muted">UPI: ${escapeHtml(b.upi_id)}</div><div class="muted">${escapeHtml(money(doc.balance_due))}</div></div></div>` : ''}
    </div>
    <div class="right"><table class="totals">${totalsRows(doc, L)}</table></div>
  </div>`;

  const terms = doc.terms ?? b.terms;
  const footer = `
  <div class="foot">
    <div class="left">
      ${doc.notes ? `<div class="label">${escapeHtml(L.notes)}</div><div class="pre">${escapeHtml(doc.notes)}</div>` : ''}
      ${terms ? `<div class="label">${escapeHtml(L.terms)}</div><div class="pre">${escapeHtml(terms)}</div>` : ''}
    </div>
    <div class="sign">
      <div>${escapeHtml(L.forBusiness(b.name))}</div>
      ${signature ? `<img src="${signature}"/>` : '<div style="height:48px"></div>'}
      <div class="muted">${escapeHtml(L.signatory)}</div>
    </div>
  </div>
  ${prefs.footer ? `<div class="custom-foot">${escapeHtml(prefs.footer)}</div>` : ''}`;

  return `<!doctype html><html lang="${prefs.language}"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<style>
${fonts.css}
${baseCss(accent, fonts.families, prefs.template)}
@page{size:A4;margin:14mm 12mm}
.head{display:flex;justify-content:space-between;gap:16px;padding-bottom:12px;border-bottom:${minimal ? '1px solid #111' : `3px solid ${accent}`};margin-bottom:12px}
.head.band{background:${accent};color:#fff;border:none;border-radius:10px;padding:16px}
.head.band .biz-lines,.head.band .muted,.head.band .title-en{color:rgba(255,255,255,.85)}
.head.band .meta td{color:#fff}
.biz{display:flex;gap:12px;align-items:flex-start}
.logo{width:64px;height:64px;object-fit:contain;border-radius:8px;background:#fff}
.biz-name{font-size:18px;font-weight:700;margin-bottom:4px}
.biz-lines{color:#374151;line-height:1.45}
.doc-meta{text-align:right;min-width:200px}
.doc-title{font-size:20px;font-weight:800;margin-bottom:6px;${modern || minimal ? '' : `color:${accent};`}}
.meta td{padding:1px 0 1px 12px}
.parties{display:flex;gap:12px;margin-bottom:12px}
.box{flex:1;border:1px solid #E5E7EB;border-radius:${minimal ? 0 : 8}px;padding:8px 10px;line-height:1.45}
.label{font-size:9.5px;text-transform:uppercase;letter-spacing:.4px;color:#5B6475;font-weight:700;margin-bottom:2px}
.pname{font-weight:700;font-size:12px}
.bottom{display:flex;gap:16px;margin-top:12px}
.bottom .left{flex:1.3}.bottom .right{flex:1}
.right .totals{${modern ? `background:#F5F7FF;border-radius:10px;` : ''}}
.words{font-weight:600;margin-bottom:6px}
.qr{display:flex;gap:10px;align-items:center;margin-top:12px;border:1px dashed #CBD2E0;border-radius:8px;padding:8px}
.qr-img svg{width:96px;height:96px}
.foot{display:flex;justify-content:space-between;gap:16px;margin-top:22px;page-break-inside:avoid}
.foot .left{flex:1}
.pre{white-space:pre-wrap;margin-bottom:8px;color:#374151}
.sign{text-align:center;min-width:180px}
.sign img{max-height:60px;max-width:180px;margin:6px 0}
.custom-foot{text-align:center;color:#5B6475;margin-top:16px;font-size:10px}
tr{page-break-inside:avoid}
thead{display:table-header-group}
</style></head><body>
${doc.status === 'cancelled' ? `<div class="stamp">${escapeHtml(L.cancelled)}</div>` : ''}
${header}${party}${table}${chargesHtml}${bottom}${footer}
</body></html>`;
}

/** Narrow receipt for 58 mm / 80 mm roll printers (via the Android print system). */
function renderThermal(doc: BillDocument, b: Business, prefs: InvoicePrefs, assets: InvoiceAssets): string {
  const L = INVOICE_LABELS[prefs.language];
  const narrow = prefs.paper === 'thermal58';
  const widthMm = narrow ? 58 : 80;
  const allText = JSON.stringify(doc) + JSON.stringify(b) + prefs.footer + Object.values(L).join('');
  const fonts = fontFaces(allText, assets);
  const qr = prefs.showUpiQr && doc.balance_due > 0 && doc.status === 'final' ? safeSvg(assets.upiQrSvg) : null;
  const gst = doc.tax_mode === 'gst';
  const items = doc.lines
    .map(
      (l) => `<div class="it">
        <div class="name">${escapeHtml(l.description)}</div>
        <div class="row"><span>${formatQty(l.qty)} ${escapeHtml(l.unit)} × ${plain(l.unit_price)}${gst && l.gst_rate_bp ? ` · ${formatRate(l.gst_rate_bp)}` : ''}${l.discount ? ` · -${plain(l.discount)}` : ''}</span><span>${plain(l.total)}</span></div>
      </div>`,
    )
    .join('');
  const tax = gst
    ? doc.interstate
      ? `<div class="row"><span>IGST</span><span>${plain(doc.igst_total)}</span></div>`
      : `<div class="row"><span>CGST</span><span>${plain(doc.cgst_total)}</span></div><div class="row"><span>${escapeHtml(doc.sgst_label)}</span><span>${plain(doc.sgst_total)}</span></div>`
    : '';
  return `<!doctype html><html lang="${prefs.language}"><head><meta charset="utf-8"/>
<style>
${fonts.css}
${baseCss('#111111', fonts.families, 'minimal')}
@page{size:${widthMm}mm auto;margin:2mm}
body{width:${widthMm - 6}mm;font-size:${narrow ? 9 : 10.5}px;line-height:1.35}
.c{text-align:center}.b{font-weight:700}
.big{font-size:${narrow ? 12 : 14}px;font-weight:800}
.hr{border-top:1px dashed #000;margin:4px 0}
.row{display:flex;justify-content:space-between;gap:6px}
.it{margin:3px 0}.name{font-weight:600}
.qr svg{width:${narrow ? 30 : 38}mm;height:${narrow ? 30 : 38}mm}
</style></head><body>
<div class="c big">${escapeHtml(b.name)}</div>
<div class="c">${escapeHtml([b.address, b.city].filter(Boolean).join(', '))}</div>
${b.phone ? `<div class="c">${escapeHtml(L.phone)}: ${escapeHtml(b.phone)}</div>` : ''}
${b.gstin ? `<div class="c">GSTIN: ${escapeHtml(b.gstin)}</div>` : ''}
<div class="hr"></div>
<div class="c b">${titleHtml(doc, prefs.language)}${doc.status === 'cancelled' ? ` — ${escapeHtml(L.cancelled)}` : ''}</div>
<div class="row"><span>${escapeHtml(L.number)} ${escapeHtml(doc.number)}</span><span>${escapeHtml(formatDate(doc.doc_date))}</span></div>
<div>${escapeHtml(L.billTo)}: ${escapeHtml(doc.party_name)}${doc.party_phone ? ` (${escapeHtml(doc.party_phone)})` : ''}</div>
${doc.party_gstin ? `<div>GSTIN: ${escapeHtml(doc.party_gstin)}</div>` : ''}
<div class="hr"></div>
${items}
<div class="hr"></div>
<div class="row"><span>${escapeHtml(L.subtotal)}</span><span>${plain(doc.gross_total)}</span></div>
${doc.discount_total ? `<div class="row"><span>${escapeHtml(L.discount)}</span><span>-${plain(doc.discount_total)}</span></div>` : ''}
${tax}
${doc.cess_total ? `<div class="row"><span>Cess</span><span>${plain(doc.cess_total)}</span></div>` : ''}
${doc.round_off ? `<div class="row"><span>${escapeHtml(L.roundOff)}</span><span>${plain(doc.round_off)}</span></div>` : ''}
<div class="hr"></div>
<div class="row big"><span>${escapeHtml(L.total)}</span><span>${escapeHtml(money(doc.grand_total))}</span></div>
${doc.amount_paid && doc.payment_status !== 'n/a' ? `<div class="row"><span>${escapeHtml(L.paid)}</span><span>${plain(doc.amount_paid)}</span></div>` : ''}
${doc.balance_due && doc.payment_status !== 'n/a' ? `<div class="row b"><span>${escapeHtml(L.balanceDue)}</span><span>${plain(doc.balance_due)}</span></div>` : ''}
${qr ? `<div class="hr"></div><div class="c qr">${qr}</div><div class="c">${escapeHtml(L.scanToPay)}</div>` : ''}
<div class="hr"></div>
<div class="c">${escapeHtml(prefs.footer || L.thankYou)}</div>
</body></html>`;
}
