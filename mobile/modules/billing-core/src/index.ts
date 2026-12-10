import { requireOptionalNativeModule } from 'expo-modules-core';

export interface BillingCoreNative {
  readonly filesDir: string;
  readonly cacheDir: string;
  call(method: string, payload: string): Promise<string>;
  /** Printers already paired in Android's Bluetooth settings. */
  bluetoothPrinters(): Promise<{ name: string; address: string; likelyPrinter: boolean }[]>;
  /**
   * Prints a job: a JSON array of segments, either raw ESC/POS bytes (`{kind:"bytes",data}` in
   * base64) or lines drawn with Android's fonts (`{kind:"text",text,right?,align,bold,big}`)
   * and sent as a bitmap `dots` wide. Resolves with the number of bytes sent.
   */
  bluetoothPrint(address: string, segmentsJson: string, dots: number): Promise<number>;
}

/**
 * The Rust engine, or null when running somewhere without the native library (Expo Go,
 * web, unit tests). The app shows a clear message instead of pretending to work.
 */
export const BillingCore = requireOptionalNativeModule<BillingCoreNative>('BillingCore');
