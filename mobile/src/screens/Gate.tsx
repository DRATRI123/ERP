/**
 * Decides what the user sees before the app proper: engine missing, key lost, first-run
 * business setup, or the lock screen.
 */
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { Button, ErrorBox, Loading, Screen, T } from '../components/ui';
import { ConfirmDialog } from '../components/pickers';
import { databasePath, startFreshKeepingOldFile } from '../database/keystore';
import { api } from '../services/engine';
import { errorMessage } from '../hooks/useEngine';
import { useSession } from '../state/session';
import { space } from '../theme';
import { BusinessForm } from './BusinessForm';
import { LockScreen } from './LockScreen';
import { RestorePanel } from './BackupScreen';

export function Gate({ children }: { children: ReactNode }) {
  const s = useSession();
  const { phase } = s;
  if (phase.name === 'starting') return <Loading />;
  if (phase.name === 'no_engine') return <NoEngine />;
  if (phase.name === 'key_lost') return <KeyLost />;
  if (phase.name === 'error') return <StartError message={phase.message} />;
  if (s.locked) return <LockScreen />;
  if (s.businesses.length === 0) return <Welcome />;
  return <>{children}</>;
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <Screen>
      <View style={{ paddingTop: space.xxl * 2, gap: space.lg }}>{children}</View>
    </Screen>
  );
}

function NoEngine() {
  return (
    <Centered>
      <T size="heading">Billing engine missing</T>
      <T tone="muted">
        This build does not include the native billing engine (the Rust core). Expo Go cannot load it. Install the APK built by
        the project's Android build (see docs/mobile/deployment.md), or run a development build with `npx expo run:android`.
      </T>
    </Centered>
  );
}

function StartError({ message }: { message: string }) {
  const { restart } = useSession();
  return (
    <Centered>
      <T size="heading">Could not open your data</T>
      <ErrorBox message={message} />
      <T tone="muted">Your data has not been changed. Try again; if this keeps happening, restore from a backup in Settings.</T>
      <Button title="Try again" onPress={() => void restart()} />
    </Centered>
  );
}

/** The database exists but its key is gone (app data cleared or a new phone). */
function KeyLost() {
  const { restart } = useSession();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'choose' | 'restore'>('choose');

  const fresh = async () => {
    try {
      await startFreshKeepingOldFile();
      await restart();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  if (mode === 'restore') {
    return (
      <Screen>
        <T size="heading" style={{ marginBottom: space.md }}>Restore from backup</T>
        <RestorePanel
          beforeRestore={async () => {
            // A restore replaces an open database: set the unreadable file aside (kept, not
            // deleted) and open a new empty one under a new key, then restore into it.
            const { key } = await startFreshKeepingOldFile();
            await api.open(databasePath(), key);
          }}
          onDone={() => void restart()}
        />
        <Button title="Back" variant="ghost" onPress={() => setMode('choose')} />
      </Screen>
    );
  }
  return (
    <Centered>
      <T size="heading">Your data is locked</T>
      <T tone="muted">
        The encryption key for the data on this phone is missing — this happens when app data is cleared or the app is moved to
        a new phone. Without the key the existing file cannot be read. You can restore an encrypted backup with its passphrase,
        or start fresh. Starting fresh keeps the unreadable file aside; nothing is deleted.
      </T>
      <ErrorBox message={error} />
      <Button title="Restore from a backup" onPress={() => setMode('restore')} />
      <Button title="Start fresh" variant="secondary" onPress={() => setConfirm(true)} />
      <ConfirmDialog
        visible={confirm}
        title="Start fresh?"
        message="The app will create a new empty database. The old encrypted file stays on the phone but cannot be opened without its key."
        confirmLabel="Start fresh"
        destructive
        typeToConfirm="FRESH"
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          void fresh();
        }}
      />
    </Centered>
  );
}

function Welcome() {
  const { reload, selectBusiness } = useSession();
  const [restoring, setRestoring] = useState(false);
  if (restoring) {
    return (
      <Screen>
        <T size="heading" style={{ marginBottom: space.md }}>Restore from backup</T>
        <RestorePanel onDone={() => void reload()} />
        <Button title="Back" variant="ghost" onPress={() => setRestoring(false)} />
      </Screen>
    );
  }
  return (
    <Screen>
      <T size="display" style={{ marginTop: space.xl }}>Welcome</T>
      <T tone="muted" style={{ marginBottom: space.xl }}>
        Set up your business to start billing. Everything stays on this phone, encrypted. You can add more businesses later.
      </T>
      <BusinessForm
        onSaved={async (b) => {
          await reload();
          await selectBusiness(b.id);
        }}
      />
      <Button title="I have a backup — restore it" variant="ghost" onPress={() => setRestoring(true)} />
    </Screen>
  );
}
