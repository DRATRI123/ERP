/** Bluetooth thermal printer: choose a paired printer, paper width, QR and cutter; test print. */
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Chips, ErrorBox, ListItem, Loading, Screen, SectionTitle, T, Toggle } from '../components/ui';
import { errorMessage } from '../hooks/useEngine';
import type { ThermalWidth } from '../services/escpos';
import { loadPrinter, pairedPrinters, printerAvailable, printTestPage, savePrinter, type PairedPrinter, type PrinterPrefs } from '../services/printer';
import { space } from '../theme';

const WIDTHS: { key: ThermalWidth; label: string }[] = [
  { key: 'thermal58', label: '58 mm (2 inch)' },
  { key: 'thermal80', label: '80 mm (3 inch)' },
];

export function PrinterScreen() {
  const [saved, setSaved] = useState<PrinterPrefs | null | undefined>(undefined);
  const [devices, setDevices] = useState<PairedPrinter[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void loadPrinter().then(setSaved).catch((e) => { setSaved(null); setError(errorMessage(e)); });
  }, []);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    setNote(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const update = (p: PrinterPrefs | null) =>
    run('save', async () => {
      await savePrinter(p);
      setSaved(p);
    });

  if (saved === undefined) return <Loading />;

  if (!printerAvailable()) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Bluetooth printer' }} />
        <T>Bluetooth printing works in the installed Android app only.</T>
      </Screen>
    );
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Bluetooth printer' }} />
      <ErrorBox message={error} />
      {saved ? (
        <Card>
          <T weight="700">{saved.name}</T>
          <T size="small" tone="muted">{saved.address}</T>
          <Chips label="Paper width" value={saved.width} onChange={(k) => void update({ ...saved, width: k })} options={WIDTHS} />
          <Toggle label="Print UPI QR for the amount due" hint="Most thermal printers can print QR codes; the test page shows whether yours can." value={saved.upiQr} onChange={(v) => void update({ ...saved, upiQr: v })} />
          <Toggle label="Cut paper after printing" hint="Ignored by printers without a cutter." value={saved.cut} onChange={(v) => void update({ ...saved, cut: v })} />
          <View style={{ gap: space.sm, marginTop: space.sm }}>
            <Button
              title="Print test page"
              loading={busy === 'test'}
              onPress={() => void run('test', async () => { await printTestPage(saved); setNote('Test page sent. Check the width ruler, the right-aligned amount and the QR code.'); })}
            />
            <Button title="Forget this printer" variant="ghost" onPress={() => void update(null)} />
          </View>
        </Card>
      ) : (
        <T tone="muted">No printer chosen. Pair the printer in Android's Bluetooth settings first (its PIN is often 0000 or 1234), then find it here.</T>
      )}
      {note ? <T size="small" tone="success" style={{ marginTop: space.sm }}>{note}</T> : null}

      <SectionTitle>Paired devices</SectionTitle>
      <Button title={devices ? 'Refresh' : 'Find paired printers'} variant="secondary" loading={busy === 'scan'} onPress={() => void run('scan', async () => setDevices(await pairedPrinters()))} />
      {devices ? (
        devices.length ? (
          <Card style={{ padding: 0, overflow: 'hidden', marginTop: space.md }}>
            {devices.map((d) => (
              <ListItem
                key={d.address}
                title={d.name}
                subtitle={`${d.address}${d.likelyPrinter ? ' · printer' : ''}`}
                right={saved?.address === d.address ? 'Chosen' : 'Use'}
                onPress={() => void update({ address: d.address, name: d.name, width: saved?.width ?? 'thermal58', upiQr: saved?.upiQr ?? true, cut: saved?.cut ?? true })}
              />
            ))}
          </Card>
        ) : (
          <T tone="muted" style={{ marginTop: space.md }}>No paired Bluetooth devices. Pair the printer in Android's Bluetooth settings, then refresh.</T>
        )
      ) : null}
      <T size="caption" tone="muted" style={{ marginTop: space.lg }}>
        English text prints in the printer's own font. Gujarati and Hindi lines (item or customer names) are drawn by the phone and printed as images, so they print on any ESC/POS printer that supports raster images; the test page includes such a line.
      </T>
    </Screen>
  );
}
