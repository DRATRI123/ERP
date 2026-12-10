/**
 * Encrypted backups. A backup is a SQLCipher database encrypted with a passphrase the user
 * chooses (PBKDF2 inside SQLCipher); without the passphrase it cannot be read — not even by us.
 *
 * Restore always shows a preview first and needs a typed confirmation. The data being replaced
 * is kept on the phone as a copy, so a restore can itself be undone.
 */
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { ConfirmDialog } from '../components/pickers';
import { Badge, Button, Card, Chips, ErrorBox, Field, KV, Screen, SectionTitle, T } from '../components/ui';
import { backupDirPath } from '../database/keystore';
import { errorMessage, useEngineQuery } from '../hooks/useEngine';
import type { BackupPreview } from '../models/types';
import { disableAutoBackup, enableAutoBackup, KEEP, loadAutoBackup, runAutoBackupIfDue, updateAutoBackup, type AutoBackupPrefs, type Frequency } from '../services/autoBackup';
import { api } from '../services/engine';
import { ensureDir, toPath, toUri } from '../services/files';
import { useSession } from '../state/session';
import { space } from '../theme';
import { formatDate } from '../utilities/dates';

const MIN_PASSPHRASE = 8;

function stamp(): string {
  const d = new Date();
  const p = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function sizeText(bytes: number): string {
  if (bytes > 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function BackupScreen() {
  const { touch } = useSession();
  const status = useEngineQuery(() => api.security.status(), []);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ path: string; size: number } | null>(null);

  const create = async () => {
    setError(null);
    if (pass.length < MIN_PASSPHRASE) return setError(`Use a passphrase of at least ${MIN_PASSPHRASE} characters`);
    if (pass !== pass2) return setError('The two passphrases do not match');
    setBusy(true);
    try {
      ensureDir(backupDirPath());
      const path = `${backupDirPath()}/billing-backup-${stamp()}.bcbk`;
      const r = await api.backup.create(path, pass);
      setMade({ path: r.path, size: r.size_bytes });
      setPass('');
      setPass2('');
      touch();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    if (!made) return;
    await Sharing.shareAsync(toUri(made.path), { mimeType: 'application/octet-stream', dialogTitle: 'Save backup' });
  };

  const saveToFolder = async () => {
    if (!made) return;
    try {
      const dir = await Directory.pickDirectoryAsync();
      const src = new File(toUri(made.path));
      const name = made.path.split('/').pop()!;
      const out = dir.createFile(name, 'application/octet-stream');
      out.write(await src.bytes());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Screen>
      <Card>
        <T weight="700">Last backup</T>
        <T tone="muted">{status.data?.last_backup_at ? formatDate(status.data.last_backup_at) : 'Never'}</T>
        <T size="small" tone="muted" style={{ marginTop: space.sm }}>
          Backups are encrypted with your passphrase. Keep it safe: without it a backup cannot be restored, and it cannot be
          recovered. Copy backups off the phone (Drive, email, computer) — a backup that stays on a lost phone does not help.
        </T>
      </Card>

      <SectionTitle>Create backup</SectionTitle>
      <ErrorBox message={error} />
      <Field label="Backup passphrase" value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" autoCorrect={false} />
      <Field label="Repeat passphrase" value={pass2} onChangeText={setPass2} secureTextEntry autoCapitalize="none" autoCorrect={false} />
      <Button title="Create encrypted backup" onPress={() => void create()} loading={busy} />
      {made ? (
        <Card style={{ marginTop: space.md }}>
          <Badge label="Verified backup created" tone="success" />
          <T style={{ marginTop: space.sm }}>{made.path.split('/').pop()}</T>
          <T size="small" tone="muted">{sizeText(made.size)}</T>
          <View style={{ gap: space.sm, marginTop: space.md }}>
            <Button title="Share / upload…" variant="secondary" onPress={() => void share()} />
            <Button title="Save to a folder…" variant="secondary" onPress={() => void saveToFolder()} />
          </View>
        </Card>
      ) : null}

      <SectionTitle>Automatic backup</SectionTitle>
      <AutoBackupPanel onRan={() => { status.reload?.(); touch(); }} />

      <SectionTitle>Restore</SectionTitle>
      <RestorePanel onDone={() => touch()} />
    </Screen>
  );
}

const FREQUENCIES: { key: Frequency; label: string }[] = [
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
];

async function pickFolder(): Promise<{ uri: string; name: string }> {
  const dir = await Directory.pickDirectoryAsync();
  const name = decodeURIComponent(dir.uri.split('/').pop() ?? '').split(':').pop() || 'chosen folder';
  return { uri: dir.uri, name };
}

/** Turn automatic backups on/off, choose daily or weekly and an off-phone folder. */
function AutoBackupPanel({ onRan }: { onRan: () => void }) {
  const [prefs, setPrefs] = useState<AutoBackupPrefs | null | undefined>(undefined);
  const [frequency, setFrequency] = useState<Frequency>('daily');
  const [folder, setFolder] = useState<{ uri: string; name: string } | null>(null);
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadAutoBackup().then(setPrefs).catch((e) => { setPrefs(null); setError(errorMessage(e)); });
  }, []);

  const run = async (key: string, f: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  if (prefs === undefined) return null;

  if (!prefs) {
    return (
      <Card>
        <T size="small" tone="muted">
          Makes an encrypted backup when one is due, the next time the app is open (it cannot run while the app is closed). The newest {KEEP} stay on
          the phone; choose a folder — such as a Google Drive folder or SD card — to also keep a copy off the phone.
        </T>
        <ErrorBox message={error} />
        <Chips label="How often" value={frequency} onChange={setFrequency} options={FREQUENCIES} />
        <Field label="Passphrase for automatic backups" value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" autoCorrect={false} />
        <Field label="Repeat passphrase" value={pass2} onChangeText={setPass2} secureTextEntry autoCapitalize="none" autoCorrect={false} />
        <T size="caption" tone="muted" style={{ marginBottom: space.sm }}>
          Kept in this phone's secure keystore so backups can run on their own. Write it down: restoring on another phone needs it.
        </T>
        <Button title={folder ? `Folder: ${folder.name}` : 'Choose folder (optional)…'} variant="ghost" onPress={() => void run('folder', async () => setFolder(await pickFolder()))} />
        <Button
          title="Turn on automatic backup"
          loading={busy === 'on'}
          onPress={() =>
            void run('on', async () => {
              if (pass !== pass2) throw new Error('The two passphrases do not match');
              await enableAutoBackup(frequency, pass, folder);
              setPass('');
              setPass2('');
              setPrefs(await runAutoBackupIfDue(true));
              onRan();
            })
          }
        />
      </Card>
    );
  }

  return (
    <Card>
      <KV k="Status" v={`On · ${prefs.frequency}`} />
      <KV k="Last automatic backup" v={prefs.lastRunAt ? formatDate(prefs.lastRunAt) : 'Not yet'} />
      <KV k="Copy to folder" v={prefs.folderName ?? 'None (phone only)'} />
      <ErrorBox message={error ?? prefs.lastError ?? prefs.lastFolderError} />
      <Chips label="How often" value={prefs.frequency} onChange={(f) => void run('freq', async () => setPrefs(await updateAutoBackup({ frequency: f })))} options={FREQUENCIES} />
      <View style={{ gap: space.sm }}>
        <Button
          title="Back up now"
          variant="secondary"
          loading={busy === 'now'}
          onPress={() => void run('now', async () => { setPrefs(await runAutoBackupIfDue(true)); onRan(); })}
        />
        <Button
          title={prefs.folderUri ? 'Change folder…' : 'Choose folder…'}
          variant="ghost"
          onPress={() => void run('folder', async () => { const f = await pickFolder(); setPrefs(await updateAutoBackup({ folderUri: f.uri, folderName: f.name })); })}
        />
        {prefs.folderUri ? (
          <Button title="Stop copying to folder" variant="ghost" onPress={() => void run('nofolder', async () => setPrefs(await updateAutoBackup({ folderUri: null, folderName: null })))} />
        ) : null}
        <Button title="Turn off automatic backup" variant="ghost" onPress={() => void run('off', async () => { await disableAutoBackup(); setPrefs(null); })} />
      </View>
      <T size="caption" tone="muted" style={{ marginTop: space.sm }}>
        Turning off forgets the passphrase on this phone; backups already made are kept. Files copied to your folder are never deleted by the app.
      </T>
    </Card>
  );
}

/** Pick → passphrase → preview → typed confirmation → restore. */
export function RestorePanel({ onDone, beforeRestore }: { onDone: () => void; beforeRestore?: () => Promise<void> }) {
  const session = useSession();
  const [file, setFile] = useState<{ path: string; name: string } | null>(null);
  const [pass, setPass] = useState('');
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const pick = async () => {
    setError(null);
    setPreview(null);
    const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: '*/*' });
    if (r.canceled || !r.assets[0]) return;
    const a = r.assets[0];
    // Work on a copy inside the app, so the original file is never touched.
    const dir = ensureDir(`${backupDirPath()}/incoming`);
    const target = new File(dir, `incoming-${Date.now()}.bcbk`);
    new File(a.uri).copy(target);
    setFile({ path: toPath(target.uri), name: a.name });
  };

  const inspect = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      setPreview(await api.backup.inspect(file.path, pass));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      if (beforeRestore) await beforeRestore();
      const r = await api.backup.restore(file.path, pass);
      setDone(r.previous_copy);
      await session.reload();
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };

  if (done) {
    return (
      <Card>
        <Badge label="Restored" tone="success" />
        <T style={{ marginTop: space.sm }}>Your data was replaced with the backup.</T>
        <T size="small" tone="muted">The data that was replaced is kept on the phone as {done.split('/').pop()}.</T>
      </Card>
    );
  }

  const m = preview?.manifest;
  const canRestore = !!preview && preview.compatible && preview.integrity_ok;
  return (
    <View>
      <ErrorBox message={error} />
      <Button title={file ? `Chosen: ${file.name}` : 'Choose backup file…'} variant="secondary" onPress={() => void pick()} />
      {file ? (
        <View style={{ marginTop: space.md }}>
          <Field label="Backup passphrase" value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" autoCorrect={false} />
          <Button title="Check backup" onPress={() => void inspect()} loading={busy && !confirm} disabled={!pass} />
        </View>
      ) : null}
      {preview ? (
        <Card style={{ marginTop: space.md }}>
          <Badge label={canRestore ? 'Backup is readable and intact' : 'This backup cannot be restored'} tone={canRestore ? 'success' : 'danger'} />
          {m ? (
            <View style={{ marginTop: space.sm }}>
              <KV k="Created" v={formatDate(m.created_at)} />
              <KV k="Businesses" v={m.businesses.join(', ') || '—'} />
              <KV k="Documents" v={String(m.documents)} />
              <KV k="Products" v={String(m.products)} />
              <KV k="Customers & suppliers" v={String(m.parties)} />
              <KV k="Payments" v={String(m.payments)} />
              <KV k="App version" v={m.app_version} />
            </View>
          ) : null}
          {preview.problems.map((p) => (
            <T key={p} tone="danger" size="small">• {p}</T>
          ))}
          {canRestore ? (
            <Button title="Restore this backup…" variant="danger" style={{ marginTop: space.md }} onPress={() => setConfirm(true)} />
          ) : null}
        </Card>
      ) : null}
      <ConfirmDialog
        visible={confirm}
        busy={busy}
        title="Replace all current data?"
        message="Everything currently in the app will be replaced by this backup. A copy of the current data is kept on the phone so this can be undone."
        confirmLabel="Restore"
        destructive
        typeToConfirm="RESTORE"
        onCancel={() => setConfirm(false)}
        onConfirm={() => void restore()}
      />
    </View>
  );
}
