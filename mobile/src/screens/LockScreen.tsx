import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { PinPad } from '../components/pickers';
import { Button, ErrorBox, Screen, T } from '../components/ui';
import { errorMessage } from '../hooks/useEngine';
import { useT } from '../i18n/context';
import { authenticate, biometricAvailable, biometricEnabled } from '../services/biometrics';
import { api } from '../services/engine';
import { useSession } from '../state/session';
import { space } from '../theme';

export const PIN_LENGTH = 6;

export function LockScreen() {
  const { unlock } = useSession();
  const { tr } = useT();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [bio, setBio] = useState(false);
  const [busy, setBusy] = useState(false);

  const tryBiometric = async () => {
    if (await authenticate()) unlock();
  };

  useEffect(() => {
    void (async () => {
      const on = (await biometricEnabled()) && (await biometricAvailable());
      setBio(on);
      if (on) await tryBiometric();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (value: string) => {
    setBusy(true);
    try {
      const r = await api.security.verifyPin(value);
      if (r.ok) {
        unlock();
        return;
      }
      setError(r.locked_seconds > 0 ? tr('lock.tooMany', { seconds: r.locked_seconds }) : tr('lock.wrong', { count: r.failures }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPin('');
      setBusy(false);
    }
  };

  return (
    <Screen>
      <View style={{ alignItems: 'center', paddingTop: space.xxl * 2, gap: space.lg }}>
        <T size="heading">{tr('lock.enterPin')}</T>
        <T tone="muted">{tr('lock.locked')}</T>
        <ErrorBox message={error} />
        <PinPad length={PIN_LENGTH} value={pin} onChange={setPin} onSubmit={(v) => !busy && void submit(v)} />
        {bio ? <Button title={tr('lock.fingerprint')} variant="secondary" onPress={() => void tryBiometric()} /> : null}
      </View>
    </Screen>
  );
}
