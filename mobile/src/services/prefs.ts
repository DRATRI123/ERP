/** Print preferences per business, stored by the engine (encrypted with the rest of the data). */
import { api } from './engine';
import { DEFAULT_INVOICE_PREFS, type InvoicePrefs } from './invoiceHtml';

export async function loadInvoicePrefs(businessId: string): Promise<InvoicePrefs> {
  const saved = await api.settings.get<Partial<InvoicePrefs>>(`pref.invoice.${businessId}`);
  return { ...DEFAULT_INVOICE_PREFS, ...(saved ?? {}) };
}

export async function saveInvoicePrefs(businessId: string, prefs: InvoicePrefs): Promise<void> {
  await api.settings.set(`pref.invoice.${businessId}`, prefs);
}
