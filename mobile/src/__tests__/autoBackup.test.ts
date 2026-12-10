import * as autoBackup from '../services/autoBackup';
import { backupFileName, isDue, KEEP, toPrune } from '../services/autoBackup';

const mockStore = new Map<string, string>();
const mockSettings = new Map<string, unknown>();
const mockFiles = new Map<string, string[]>(); // dir uri -> names
const mockCreated: string[] = [];
const mockBackupCreate = jest.fn(async (path: string, _pass: string) => {
  const dir = path.slice(0, path.lastIndexOf('/'));
  mockFiles.set(`file://${dir}`, [...(mockFiles.get(`file://${dir}`) ?? []), path.split('/').pop()!]);
  return { path, size_bytes: 10, manifest: {} };
});

jest.mock('expo-secure-store', () => ({
  setItemAsync: async (k: string, v: string) => void mockStore.set(k, v),
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  deleteItemAsync: async (k: string) => void mockStore.delete(k),
}));

jest.mock('../services/engine', () => ({
  api: {
    settings: {
      get: async (k: string) => mockSettings.get(k) ?? null,
      set: async (k: string, v: unknown) => void mockSettings.set(k, v),
    },
    backup: { create: (path: string, pass: string) => mockBackupCreate(path, pass) },
  },
}));

jest.mock('../database/keystore', () => ({ backupDirPath: () => '/data/app/files/backups' }));

jest.mock('expo-file-system', () => {
  class Directory {
    uri: string;
    constructor(u: string) {
      this.uri = u;
    }
    get exists() { return true; }
    create() {}
    list() { return (mockFiles.get(this.uri) ?? []).map((name) => ({ name })); }
    createFile(name: string) {
      if (this.uri.includes('revoked')) throw new Error('permission revoked');
      mockCreated.push(`${this.uri}/${name}`);
      return { write: () => undefined };
    }
  }
  class File {
    name: string;
    dir: { uri: string } | string;
    constructor(d: { uri: string } | string, n?: string) {
      this.dir = d;
      this.name = n ?? '';
    }
    delete() {
      const d = typeof this.dir === 'string' ? this.dir : this.dir.uri;
      mockFiles.set(d, (mockFiles.get(d) ?? []).filter((n) => n !== this.name));
    }
    async bytes() { return new Uint8Array([1, 2, 3]); }
  }
  return { Directory, File };
});

describe('automatic backup scheduling', () => {
  it('is due when never run, after the interval, or when the clock went backwards', () => {
    const now = new Date('2026-12-10T10:00:00Z');
    expect(isDue(null, 'daily', now)).toBe(true);
    expect(isDue('2026-12-09T12:00:00Z', 'daily', now)).toBe(false);
    expect(isDue('2026-12-09T10:30:00Z', 'daily', now)).toBe(true); // within the hour of slack
    expect(isDue('2026-12-05T10:00:00Z', 'weekly', now)).toBe(false);
    expect(isDue('2026-12-03T10:00:00Z', 'weekly', now)).toBe(true);
    expect(isDue('2027-01-01T00:00:00Z', 'daily', now)).toBe(true);
    expect(isDue('garbage', 'daily', now)).toBe(true);
  });

  it('keeps only the newest automatic backups and never touches other files', () => {
    const names = Array.from({ length: 10 }, (_, i) => backupFileName(new Date(2026, 0, i + 1)));
    const prune = toPrune([...names, 'billing-backup-20260101-000000.bcbk', 'notes.txt']);
    expect(prune).toHaveLength(10 - KEEP);
    expect(prune).toEqual(names.slice(0, 10 - KEEP));
    expect(toPrune(names.slice(0, 3))).toEqual([]);
  });
});

describe('automatic backup run', () => {
  beforeEach(() => {
    mockStore.clear();
    mockSettings.clear();
    mockFiles.clear();
    mockCreated.length = 0;
    mockBackupCreate.mockClear();
  });

  it('does nothing until turned on, then backs up with the stored passphrase and copies to the folder', async () => {
    const m = autoBackup;
    expect(await m.runAutoBackupIfDue()).toBeNull();
    expect(mockBackupCreate).not.toHaveBeenCalled();

    await expect(m.enableAutoBackup('daily', 'short', null)).rejects.toThrow(/at least/);
    await m.enableAutoBackup('daily', 'correct horse battery', { uri: 'content://tree/Drive', name: 'Drive' });
    const p = await m.runAutoBackupIfDue();
    expect(mockBackupCreate).toHaveBeenCalledTimes(1);
    expect(mockBackupCreate.mock.calls[0]![1]).toBe('correct horse battery');
    expect(p?.lastRunAt).toBeTruthy();
    expect(p?.lastError).toBeNull();
    expect(mockCreated).toEqual([`content://tree/Drive/${p!.lastFile}`]);
    // the passphrase is only in the secure store, never in the engine settings
    expect(JSON.stringify([...mockSettings.values()])).not.toContain('correct horse battery');

    // not due again the same day
    await m.runAutoBackupIfDue();
    expect(mockBackupCreate).toHaveBeenCalledTimes(1);
  });

  it('prunes old backups in app storage and reports a folder it cannot write to', async () => {
    const m = autoBackup;
    const dir = 'file:///data/app/files/backups/auto';
    mockFiles.set(dir, Array.from({ length: KEEP }, (_, i) => backupFileName(new Date(2020, 0, i + 1))));
    await m.enableAutoBackup('weekly', 'correct horse battery', { uri: 'content://tree/revoked', name: 'Old SD card' });
    const p = await m.runAutoBackupIfDue(true);
    expect(mockFiles.get(dir)).toHaveLength(KEEP);
    expect(mockFiles.get(dir)).toContain(p!.lastFile);
    expect(p?.lastError).toBeNull();
    expect(p?.lastFolderError).toMatch(/Old SD card/);
  });

  it('records a missing passphrase instead of failing silently, and forgets it when turned off', async () => {
    const m = autoBackup;
    await m.enableAutoBackup('daily', 'correct horse battery', null);
    mockStore.clear();
    const p = await m.runAutoBackupIfDue(true);
    expect(mockBackupCreate).not.toHaveBeenCalled();
    expect(p?.lastError).toMatch(/passphrase is missing/);
    await m.enableAutoBackup('daily', 'correct horse battery', null);
    await m.disableAutoBackup();
    expect(mockStore.size).toBe(0);
    expect(await m.loadAutoBackup()).toBeNull();
  });
});
