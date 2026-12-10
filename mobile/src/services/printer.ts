/**
 * Direct Bluetooth thermal printing: choose a paired printer once, then print receipts in one
 * tap. The printer choice is stored by the engine with the rest of the (encrypted) settings.
 */
import { PermissionsAndroid, Platform } from 'react-native';

import { BillingCore } from '../../modules/billing-core/src';
import type { BillDocument, Business } from '../models/types';
import { api } from './engine';
import { buildReceipt, buildTestPage, type PrintJob, type ThermalWidth } from './escpos';

export interface PrinterPrefs {
  address: string;
  name: string;
  width: ThermalWidth;
  upiQr: boolean;
  cut: boolean;
}

export interface PairedPrinter {
  name: string;
  address: string;
  likelyPrinter: boolean;
}

const KEY = 'pref.printer.bluetooth';

export class PrinterError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }
}

export function printerAvailable(): boolean {
  return Platform.OS === 'android' && !!BillingCore?.bluetoothPrint;
}

export async function loadPrinter(): Promise<PrinterPrefs | null> {
  return (await api.settings.get<PrinterPrefs>(KEY)) ?? null;
}

export async function savePrinter(p: PrinterPrefs | null): Promise<void> {
  await api.settings.set(KEY, p);
}

/** Android 12+ needs the "Nearby devices" permission at run time. */
async function ensurePermission(): Promise<void> {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 31) return;
  const perm = PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT;
  if (await PermissionsAndroid.check(perm)) return;
  const r = await PermissionsAndroid.request(perm, {
    title: 'Bluetooth printer',
    message: 'Allow Nearby devices so the app can print to your paired Bluetooth printer. Nothing else is scanned or shared.',
    buttonPositive: 'Allow',
    buttonNegative: 'Not now',
  });
  if (r !== PermissionsAndroid.RESULTS.GRANTED) {
    throw new PrinterError(
      r === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN
        ? 'Nearby devices permission is off. Turn it on in Android Settings → Apps → Billing → Permissions.'
        : 'Bluetooth printing needs the Nearby devices permission.',
      'ERR_PRINTER_PERMISSION',
    );
  }
}

function native() {
  if (!printerAvailable()) throw new PrinterError('Bluetooth printing needs the installed Android app.', 'ERR_NO_PRINTER_MODULE');
  return BillingCore!;
}

export async function pairedPrinters(): Promise<PairedPrinter[]> {
  const m = native();
  await ensurePermission();
  return m.bluetoothPrinters();
}

async function send(address: string, job: PrintJob): Promise<void> {
  const m = native();
  await ensurePermission();
  await m.bluetoothPrint(address, JSON.stringify(job.segments), job.dots);
}

export async function printTestPage(p: PrinterPrefs): Promise<void> {
  await send(p.address, buildTestPage(p.width));
}

/** Prints a document receipt; Gujarati/Hindi lines are drawn by the phone and sent as images. */
export async function printReceipt(doc: BillDocument, business: Business, p: PrinterPrefs, footer?: string): Promise<void> {
  let upiLink: string | null = null;
  if (p.upiQr && business.upi_id && doc.balance_due > 0 && doc.status === 'final') {
    upiLink = await api.util.upiLink(business.upi_id, business.name, doc.balance_due, doc.number);
  }
  await send(p.address, buildReceipt(doc, business, { width: p.width, upiLink, footer, cut: p.cut }));
}
