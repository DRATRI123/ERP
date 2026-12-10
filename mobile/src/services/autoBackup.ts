/**
 * Automatic encrypted backups.
 *
 * When turned on, a backup is made the first time the app is open after one is due (daily or
 * weekly) — the app does not run while closed, so nothing happens until it is opened. The
 * passphrase is kept in the Android Keystore through SecureStore, never in plain text or in
 * the database. The last KEEP backups stay in app storage; each new one is also copied to a
 * folder the user picked (an SD card, or a Google Drive / OneDrive folder through Android's
 * folder picker), so a copy survives losing the phone. Copies in that folder are never deleted
 * by the app.
 */
import { Directory, File } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';

import { backupDirPath } from '../database/keystore';
import { api } from './engine';
import { ensureDir, toUri } from './files';

export type Frequency = 'daily' | 'weekly';

export interface AutoBackupPrefs {
  frequency: Frequency;
  /** Folder picked with Android's folder picker (content:// URI), or null for app storage only. */
  folderUri: string | null;
  folderName: string | null;
  lastRunAt: string | null;
  lastFile: string | null;
  /** Last problem, shown on the Backup screen until a run succeeds. */
  lastError: string | null;
  lastFolderError: string | null;
}

const PREF_KEY = 'pref.backup.auto';
const PASS_KEY = 'billing.auto_backup_passphrase';
export const KEEP = 7;
export const MIN_PASSPHRASE = 8;
const PREFIX = 'auto-backup-';

const HOURS: Record<Frequency, number> = { daily: 24, weekly: 24 * 7 };

/** Due when it never ran, or the interval has passed (with an hour of slack for "same time tomorrow"). */
export function isDue(lastRunAt: string | null, frequency: Frequency, now: Date = new Date()): boolean {
  if (!lastRunAt) return true;
  const last = Date.parse(lastRunAt);
  if (Number.isNaN(last) || last > now.getTime()) return true;
  return now.getTime() - last >= (HOURS[frequency] - 1) * 3600_000;
}

/** Names of automatic backups to delete so that only the newest `keep` remain. */
export function toPrune(names: string[], keep: number = KEEP): string[] {
  const mine = names.filter((n) => n.startsWith(PREFIX) && n.endsWith('.bcbk')).sort();
  return mine.slice(0, Math.max(0, mine.length - keep));
}

export function backupFileName(now: Date = new Date()): string {
  const p = (n: number) => n.toString().padStart(2, '0');
  return `${PREFIX}${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}.bcbk`;
}

export function autoBackupDir(): string {
  return `${backupDirPath()}/auto`;
}

export async function loadAutoBackup(): Promise<AutoBackupPrefs | null> {
  return (await api.settings.get<AutoBackupPrefs>(PREF_KEY)) ?? null;
}

async function save(p: AutoBackupPrefs | null): Promise<void> {
  await api.settings.set(PREF_KEY, p);
}

export async function enableAutoBackup(frequency: Frequency, passphrase: string, folder: { uri: string; name: string } | null): Promise<AutoBackupPrefs> {
  if (passphrase.length < MIN_PASSPHRASE) throw new Error(`Use a passphrase of at least ${MIN_PASSPHRASE} characters`);
  await SecureStore.setItemAsync(PASS_KEY, passphrase);
  const prev = await loadAutoBackup();
  const p: AutoBackupPrefs = {
    frequency,
    folderUri: folder?.uri ?? null,
    folderName: folder?.name ?? null,
    lastRunAt: prev?.lastRunAt ?? null,
    lastFile: prev?.lastFile ?? null,
    lastError: null,
    lastFolderError: null,
  };
  await save(p);
  return p;
}

export async function updateAutoBackup(change: Partial<Pick<AutoBackupPrefs, 'frequency' | 'folderUri' | 'folderName'>>): Promise<AutoBackupPrefs | null> {
  const prev = await loadAutoBackup();
  if (!prev) return null;
  const p = { ...prev, ...change, lastFolderError: 'folderUri' in change ? null : prev.lastFolderError };
  await save(p);
  return p;
}

/** Turns it off and forgets the passphrase. Backups already made are kept. */
export async function disableAutoBackup(): Promise<void> {
  await SecureStore.deleteItemAsync(PASS_KEY);
  await save(null);
}

let running: Promise<AutoBackupPrefs | null> | null = null;

/**
 * Makes a backup if one is due (or `force`). Never throws: problems are stored in the prefs
 * and shown on the Backup screen. Only one run at a time.
 */
export function runAutoBackupIfDue(force = false): Promise<AutoBackupPrefs | null> {
  running ??= run(force).finally(() => {
    running = null;
  });
  return running;
}

async function run(force: boolean): Promise<AutoBackupPrefs | null> {
  let p: AutoBackupPrefs | null = null;
  try {
    p = await loadAutoBackup();
    if (!p || (!force && !isDue(p.lastRunAt, p.frequency))) return p;
    const pass = await SecureStore.getItemAsync(PASS_KEY);
    if (!pass) {
      p = { ...p, lastError: 'The automatic backup passphrase is missing on this phone. Turn automatic backup off and on again.' };
      await save(p);
      return p;
    }
    const dir = ensureDir(autoBackupDir());
    const name = backupFileName();
    const path = `${autoBackupDir()}/${name}`;
    await api.backup.create(path, pass);
    p = { ...p, lastRunAt: new Date().toISOString(), lastFile: name, lastError: null };

    // keep the newest KEEP in app storage
    for (const old of toPrune(dir.list().map((e) => e.name))) {
      try {
        new File(dir, old).delete();
      } catch {
        // a file we cannot delete is not worth failing the backup for
      }
    }

    if (p.folderUri) {
      try {
        const out = new Directory(p.folderUri).createFile(name, 'application/octet-stream');
        out.write(await new File(toUri(path)).bytes());
        p = { ...p, lastFolderError: null };
      } catch (e) {
        p = { ...p, lastFolderError: `Backup made on the phone, but copying it to ${p.folderName ?? 'the folder'} failed (${e instanceof Error ? e.message : String(e)}). Choose the folder again.` };
      }
    }
    await save(p);
    return p;
  } catch (e) {
    if (!p) return null;
    p = { ...p, lastError: `Automatic backup failed: ${e instanceof Error ? e.message : String(e)}` };
    try {
      await save(p);
    } catch {
      // the engine is unavailable; nothing more to record
    }
    return p;
  }
}
