import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';

import { Badge, Button, Card, ErrorBox, Field, Screen, SectionTitle, T, Toggle } from '../components/ui';
import { errorMessage } from '../hooks/useEngine';
import { biometricAvailable, biometricEnabled, setBiometricEnabled, authenticate } from '../services/biometrics';
import { api } from '../services/engine';
import { useSession } from '../state/session';
import { space } from '../theme';
import { PIN_LENGTH } from './LockScreen';

export function SecurityScreen() {
  const s = useSession();
  const [current, setCurrent] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [bioAvail, setBioAvail] = useState(false);
  const [bio, setBio] = useState(false);

  useEffect(() => {
    void (async () => {
      setBioAvail(await biometricAvailable());
      setBio(await biometricEnabled());
    })();
  }, []);

  const run = async (f: () => Promise<void>, message: string) => {
    setError(null);
    setDone(null);
    try {
      await f();
      setDone(message);
      setCurrent('');
      setPin('');
      setPin2('');
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const setNewPin = () =>
    run(async () => {
      if (!new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) throw new Error(`The PIN must be ${PIN_LENGTH} digits`);
      if (pin !== pin2) throw new Error('The two PINs do not match');
      await api.security.setPin(pin, s.pinSet ? current : undefined);
      s.setPinSet(true);
    }, 'PIN saved');

  const removePin = () =>
    run(async () => {
      await api.security.clearPin(current);
      await setBiometricEnabled(false);
      setBio(false);
      s.setPinSet(false);
    }, 'PIN removed');

  const toggleBio = async (on: boolean) => {
    if (on && !(await authenticate('Confirm to turn on fingerprint unlock'))) return;
    await setBiometricEnabled(on);
    setBio(on);
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: 'App lock' }} />
      <Card>
        <Badge label={s.pinSet ? 'PIN is on' : 'PIN is off'} tone={s.pinSet ? 'success' : 'warning'} />
        <T size="small" tone="muted" style={{ marginTop: space.sm }}>
          The app locks when opened and after a minute in the background. The PIN is stored only as an Argon2 hash; after 5
          wrong tries the app waits before allowing more. Your data is encrypted whether or not a PIN is set.
        </T>
      </Card>
      <ErrorBox message={error} />
      {done ? <Badge label={done} tone="success" /> : null}
      <SectionTitle>{s.pinSet ? 'Change PIN' : 'Set a PIN'}</SectionTitle>
      {s.pinSet ? <Field label="Current PIN" value={current} onChangeText={setCurrent} keyboardType="number-pad" secureTextEntry maxLength={8} /> : null}
      <Field label={`New PIN (${PIN_LENGTH} digits)`} value={pin} onChangeText={setPin} keyboardType="number-pad" secureTextEntry maxLength={PIN_LENGTH} />
      <Field label="Repeat new PIN" value={pin2} onChangeText={setPin2} keyboardType="number-pad" secureTextEntry maxLength={PIN_LENGTH} />
      <Button title="Save PIN" onPress={() => void setNewPin()} />
      {s.pinSet ? (
        <>
          <SectionTitle>Fingerprint / face</SectionTitle>
          {bioAvail ? (
            <Toggle label="Unlock with fingerprint or face" hint="The PIN still works" value={bio} onChange={(v) => void toggleBio(v)} />
          ) : (
            <T tone="muted">No fingerprint or face unlock is set up on this phone.</T>
          )}
          <SectionTitle>Turn off</SectionTitle>
          <Button title="Remove PIN (enter current PIN above)" variant="ghost" onPress={() => void removePin()} disabled={!current} />
        </>
      ) : null}
    </Screen>
  );
}
