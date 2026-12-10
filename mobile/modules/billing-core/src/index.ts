import { requireOptionalNativeModule } from 'expo-modules-core';

export interface BillingCoreNative {
  readonly filesDir: string;
  readonly cacheDir: string;
  call(method: string, payload: string): Promise<string>;
}

/**
 * The Rust engine, or null when running somewhere without the native library (Expo Go,
 * web, unit tests). The app shows a clear message instead of pretending to work.
 */
export const BillingCore = requireOptionalNativeModule<BillingCoreNative>('BillingCore');
