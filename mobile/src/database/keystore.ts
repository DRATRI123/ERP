/**
 * The database key: 256 random bits generated on the device and stored with expo-secure-store,
 * which keeps it encrypted by an Android Keystore key that never leaves secure hardware. The
 * key is never written to disk in plain text, never logged and never sent anywhere.
 *
 * Losing the key (app data cleared, phone reset) makes the local database unreadable — that is
 * the point of encryption. Recovery is through an encrypted backup and its passphrase.
 */
import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';

import { BillingCore } from '../../modules/billing-core/src';

const KEY_NAME = 'billing.db.key.v1';
const STORE_OPTS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export function databasePath(): string {
  return `${BillingCore?.filesDir ?? ''}/data/billing.db`;
}

export function backupDirPath(): string {
  return `${BillingCore?.filesDir ?? ''}/backups`;
}

export function cacheDirPath(): string {
  return BillingCore?.cacheDir ?? '';
}

function toHex(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}

export function databaseExists(): boolean {
  return new File(`file://${databasePath()}`).exists;
}

export type KeyState = { status: 'ready'; key: string } | { status: 'lost' };

/**
 * Get the key, creating it on first run. If a database exists but its key is gone, report
 * `lost` instead of silently creating a new empty database over it.
 */
export async function loadOrCreateKey(): Promise<KeyState> {
  const existing = await SecureStore.getItemAsync(KEY_NAME, STORE_OPTS);
  if (existing && /^[0-9a-f]{64}$/.test(existing)) return { status: 'ready', key: existing };
  if (databaseExists()) return { status: 'lost' };
  const key = toHex(await Crypto.getRandomBytesAsync(32));
  await SecureStore.setItemAsync(KEY_NAME, key, STORE_OPTS);
  return { status: 'ready', key };
}

/** Start over when the key is lost: the unreadable file is kept aside, never deleted. */
export async function startFreshKeepingOldFile(): Promise<{ aside: string; key: string }> {
  const old = new File(`file://${databasePath()}`);
  const aside = `billing.unreadable-${Date.now()}.db`;
  if (old.exists) old.rename(aside);
  const key = toHex(await Crypto.getRandomBytesAsync(32));
  await SecureStore.setItemAsync(KEY_NAME, key, STORE_OPTS);
  return { aside, key };
}
