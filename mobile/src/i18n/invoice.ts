/**
 * Labels printed on invoices, in English, Hindi and Gujarati. The app's screens are in
 * English; printed documents can use any of the three. Amount-in-words stays in English
 * (the engine produces it), which Indian GST invoices commonly use.
 *
 * Translations were written for this app and should be reviewed by a native speaker before
 * release (see docs/mobile/tax-assumptions.md).
 */
import type { DocType } from '../models/types';

export type InvoiceLang = 'en' | 'hi' | 'gu';

export const LANGUAGE_NAMES: Record<InvoiceLang, string> = { en: 'English', hi: 'हिन्दी', gu: 'ગુજરાતી' };

export interface InvoiceLabels {
  number: string;
  date: string;
  dueDate: string;
  billTo: string;
  placeOfSupply: string;
  item: string;
  hsn: string;
  qty: string;
  rate: string;
  mrp: string;
  discount: string;
  taxable: string;
  gstRate: string;
  amount: string;
  subtotal: string;
  total: string;
  roundOff: string;
  grandTotal: string;
  amountInWords: string;
  paid: string;
  balanceDue: string;
  scanToPay: string;
  terms: string;
  notes: string;
  signatory: string;
  forBusiness: (name: string) => string;
  phone: string;
  thankYou: string;
  taxSummary: string;
  cancelled: string;
  charges: string;
  original: string;
  items: string;
}

const en: InvoiceLabels = {
  number: 'No.',
  date: 'Date',
  dueDate: 'Due date',
  billTo: 'Bill to',
  placeOfSupply: 'Place of supply',
  item: 'Item',
  hsn: 'HSN/SAC',
  qty: 'Qty',
  rate: 'Rate',
  mrp: 'MRP',
  discount: 'Disc.',
  taxable: 'Taxable value',
  gstRate: 'GST %',
  amount: 'Amount',
  subtotal: 'Subtotal',
  total: 'Total',
  roundOff: 'Round off',
  grandTotal: 'Grand total',
  amountInWords: 'Amount in words',
  paid: 'Paid',
  balanceDue: 'Balance due',
  scanToPay: 'Scan to pay with any UPI app',
  terms: 'Terms & conditions',
  notes: 'Notes',
  signatory: 'Authorised signatory',
  forBusiness: (n) => `For ${n}`,
  phone: 'Phone',
  thankYou: 'Thank you! Visit again.',
  taxSummary: 'Tax summary',
  cancelled: 'CANCELLED',
  charges: 'Other charges',
  original: 'Original for recipient',
  items: 'Items',
};

const hi: InvoiceLabels = {
  number: 'क्रमांक',
  date: 'दिनांक',
  dueDate: 'देय तिथि',
  billTo: 'ग्राहक',
  placeOfSupply: 'आपूर्ति का स्थान',
  item: 'विवरण',
  hsn: 'HSN/SAC',
  qty: 'मात्रा',
  rate: 'दर',
  mrp: 'MRP',
  discount: 'छूट',
  taxable: 'कर योग्य मूल्य',
  gstRate: 'GST %',
  amount: 'राशि',
  subtotal: 'उप-योग',
  total: 'कुल',
  roundOff: 'राउंड ऑफ',
  grandTotal: 'कुल राशि',
  amountInWords: 'शब्दों में राशि',
  paid: 'भुगतान प्राप्त',
  balanceDue: 'बकाया राशि',
  scanToPay: 'किसी भी UPI ऐप से स्कैन करके भुगतान करें',
  terms: 'नियम व शर्तें',
  notes: 'टिप्पणी',
  signatory: 'अधिकृत हस्ताक्षरकर्ता',
  forBusiness: (n) => `कृते ${n}`,
  phone: 'फ़ोन',
  thankYou: 'धन्यवाद! फिर पधारें।',
  taxSummary: 'कर सारांश',
  cancelled: 'रद्द',
  charges: 'अन्य शुल्क',
  original: 'प्राप्तकर्ता हेतु मूल प्रति',
  items: 'वस्तुएँ',
};

const gu: InvoiceLabels = {
  number: 'ક્રમાંક',
  date: 'તારીખ',
  dueDate: 'ચુકવણીની તારીખ',
  billTo: 'ગ્રાહક',
  placeOfSupply: 'પુરવઠાનું સ્થળ',
  item: 'વિગત',
  hsn: 'HSN/SAC',
  qty: 'જથ્થો',
  rate: 'દર',
  mrp: 'MRP',
  discount: 'વળતર',
  taxable: 'કરપાત્ર રકમ',
  gstRate: 'GST %',
  amount: 'રકમ',
  subtotal: 'પેટા સરવાળો',
  total: 'કુલ',
  roundOff: 'રાઉન્ડ ઓફ',
  grandTotal: 'કુલ રકમ',
  amountInWords: 'શબ્દોમાં રકમ',
  paid: 'ચૂકવેલ',
  balanceDue: 'બાકી રકમ',
  scanToPay: 'કોઈપણ UPI એપથી સ્કેન કરીને ચુકવણી કરો',
  terms: 'નિયમો અને શરતો',
  notes: 'નોંધ',
  signatory: 'અધિકૃત સહી',
  forBusiness: (n) => `${n} વતી`,
  phone: 'ફોન',
  thankYou: 'આભાર! ફરી પધારજો.',
  taxSummary: 'કર સારાંશ',
  cancelled: 'રદ',
  charges: 'અન્ય ખર્ચ',
  original: 'પ્રાપ્તકર્તા માટે અસલ નકલ',
  items: 'વસ્તુઓ',
};

export const INVOICE_LABELS: Record<InvoiceLang, InvoiceLabels> = { en, hi, gu };

/** Translated document titles; the English title is always printed too. */
const TITLES: Record<Exclude<InvoiceLang, 'en'>, Record<string, string>> = {
  hi: {
    'Tax Invoice': 'कर बीजक',
    'Bill of Supply': 'आपूर्ति बिल',
    'Credit Note (Sales Return)': 'क्रेडिट नोट (बिक्री वापसी)',
    'Debit Note (Purchase Return)': 'डेबिट नोट (खरीद वापसी)',
    Estimate: 'अनुमान पत्र',
    Quotation: 'कोटेशन',
    'Proforma Invoice': 'प्रोफ़ॉर्मा बिल',
    'Delivery Challan': 'डिलीवरी चालान',
    'Purchase Bill': 'खरीद बिल',
    'Purchase Order': 'खरीद आदेश',
  },
  gu: {
    'Tax Invoice': 'કર ભરતિયું',
    'Bill of Supply': 'પુરવઠા બિલ',
    'Credit Note (Sales Return)': 'ક્રેડિટ નોટ (વેચાણ પરત)',
    'Debit Note (Purchase Return)': 'ડેબિટ નોટ (ખરીદ પરત)',
    Estimate: 'અંદાજપત્ર',
    Quotation: 'ભાવપત્રક',
    'Proforma Invoice': 'પ્રોફોર્મા બિલ',
    'Delivery Challan': 'ડિલિવરી ચલણ',
    'Purchase Bill': 'ખરીદ બિલ',
    'Purchase Order': 'ખરીદ ઓર્ડર',
  },
};

export function translatedTitle(title: string, lang: InvoiceLang): string | null {
  if (lang === 'en') return null;
  return TITLES[lang][title] ?? null;
}

/** Short English names for document types, used across the app's screens. */
export const DOC_TYPE_NAMES: Record<DocType, string> = {
  sales_invoice: 'Sales invoice',
  credit_note: 'Credit note / sales return',
  estimate: 'Estimate',
  quotation: 'Quotation',
  proforma: 'Proforma invoice',
  delivery_challan: 'Delivery challan',
  purchase_invoice: 'Purchase bill',
  debit_note: 'Debit note / purchase return',
  purchase_order: 'Purchase order',
};
