/**
 * Turning a stored document into a PDF, printing it and sharing it. Printing goes through the
 * Android print system (any installed print service, including many thermal-printer apps);
 * direct Bluetooth ESC/POS printing is not implemented.
 */
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Linking } from 'react-native';

import type { BillDocument, Business } from '../models/types';
import { formatINR } from '../utilities/money';
import { api } from './engine';
import { cacheFile, imageDataUri, readBase64, safeFileName } from './files';
import { renderInvoiceHtml, scriptsNeeded, type InvoiceAssets, type InvoicePrefs } from './invoiceHtml';
import { loadInvoicePrefs } from './prefs';

/* eslint-disable @typescript-eslint/no-require-imports */
const FONT_MODULES = {
  gujarati: [require('../../assets/fonts/NotoSansGujarati_400Regular.ttf'), require('../../assets/fonts/NotoSansGujarati_700Bold.ttf')],
  devanagari: [require('../../assets/fonts/NotoSansDevanagari_400Regular.ttf'), require('../../assets/fonts/NotoSansDevanagari_700Bold.ttf')],
} as const;
/* eslint-enable @typescript-eslint/no-require-imports */

const fontCache = new Map<string, { regular: string; bold: string } | null>();

async function loadFont(script: keyof typeof FONT_MODULES) {
  if (fontCache.has(script)) return fontCache.get(script)!;
  try {
    const [r, b] = await Promise.all(FONT_MODULES[script].map((m) => Asset.fromModule(m).downloadAsync()));
    const [regular, bold] = await Promise.all([readBase64(r.localUri ?? r.uri), readBase64(b.localUri ?? b.uri)]);
    const v = regular && bold ? { regular, bold } : null;
    fontCache.set(script, v);
    return v;
  } catch {
    fontCache.set(script, null);
    return null;
  }
}

export async function buildInvoiceHtml(doc: BillDocument, business: Business, prefsIn?: InvoicePrefs): Promise<string> {
  const prefs = prefsIn ?? (await loadInvoicePrefs(business.id));
  const need = scriptsNeeded(doc, business, prefs);
  const assets: InvoiceAssets = {
    logo: await imageDataUri(business.logo_path),
    signature: prefs.showSignature ? await imageDataUri(prefs.signaturePath) : null,
    fonts: {
      gujarati: need.gujarati ? await loadFont('gujarati') : null,
      devanagari: need.devanagari ? await loadFont('devanagari') : null,
    },
  };
  if (prefs.showUpiQr && business.upi_id && doc.balance_due > 0 && doc.status === 'final' && doc.doc_type === 'sales_invoice') {
    try {
      const link = await api.util.upiLink(business.upi_id, business.name, doc.balance_due, `${doc.number}`);
      assets.upiQrSvg = await api.util.qrSvg(link);
    } catch {
      assets.upiQrSvg = null;
    }
  }
  return renderInvoiceHtml(doc, business, prefs, assets);
}

function pageSize(prefs: InvoicePrefs, doc: BillDocument): { width: number; height: number } | undefined {
  // Points (1/72 inch). A4 uses the default; roll paper gets a height that fits the content.
  if (prefs.paper === 'a4') return undefined;
  const width = prefs.paper === 'thermal58' ? 164 : 227;
  const height = Math.max(300, 260 + doc.lines.length * 34 + (prefs.showUpiQr ? 140 : 0));
  return { width, height };
}

/** Render to a PDF file named after the document; returns its file:// URI. */
export async function documentPdf(doc: BillDocument, business: Business): Promise<string> {
  const prefs = await loadInvoicePrefs(business.id);
  const html = await buildInvoiceHtml(doc, business, prefs);
  const { uri } = await Print.printToFileAsync({ html, ...pageSize(prefs, doc) });
  const target = cacheFile(`${safeFileName(`${doc.title}-${doc.number}`)}.pdf`);
  if (target.exists) target.delete();
  new File(uri).move(target);
  return target.uri;
}

export async function printDocument(doc: BillDocument, business: Business): Promise<void> {
  const prefs = await loadInvoicePrefs(business.id);
  const html = await buildInvoiceHtml(doc, business, prefs);
  await Print.printAsync({ html, ...pageSize(prefs, doc) });
}

/** Opens the share sheet with the PDF; WhatsApp, email, Drive etc. appear there. */
export async function shareDocument(doc: BillDocument, business: Business): Promise<void> {
  const uri = await documentPdf(doc, business);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device');
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `${doc.title} ${doc.number}`, UTI: 'com.adobe.pdf' });
}

/** Indian mobile number in international form for wa.me, or null. */
export function whatsappNumber(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return digits;
  return null;
}

/**
 * Opens a WhatsApp chat with the customer and a short text summary. WhatsApp links cannot carry
 * a file, so the PDF itself is sent with shareDocument.
 */
export async function whatsappSummary(doc: BillDocument, business: Business): Promise<void> {
  const lines = [
    `${business.name}`,
    `${doc.title} ${doc.number} dated ${doc.doc_date}`,
    `Amount: ${formatINR(doc.grand_total)}`,
    doc.balance_due > 0 ? `Balance due: ${formatINR(doc.balance_due)}` : 'Paid in full. Thank you!',
    business.upi_id && doc.balance_due > 0 ? `UPI: ${business.upi_id}` : '',
  ].filter(Boolean);
  const n = whatsappNumber(doc.party_phone);
  const url = `https://wa.me/${n ?? ''}?text=${encodeURIComponent(lines.join('\n'))}`;
  await Linking.openURL(url);
}
