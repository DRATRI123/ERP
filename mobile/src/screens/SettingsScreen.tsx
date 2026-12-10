import { router } from 'expo-router';
import { useContext, useState } from 'react';
import { Alert } from 'react-native';

import { PickerModal } from '../components/pickers';
import { Badge, Card, ListItem, Screen, SectionTitle, Segmented, T } from '../components/ui';
import { errorMessage } from '../hooks/useEngine';
import { routes } from '../navigation/routes';
import { api } from '../services/engine';
import { useSession } from '../state/session';
import { space, ThemePreferenceContext, type ThemePreference } from '../theme';

export function SettingsScreen() {
  const s = useSession();
  const { pref, setPref } = useContext(ThemePreferenceContext);
  const [switcher, setSwitcher] = useState(false);
  const [checking, setChecking] = useState(false);

  const integrity = async () => {
    setChecking(true);
    try {
      const r = await api.integrity();
      Alert.alert(
        r.ok ? 'All checks passed' : 'Problems found',
        r.ok
          ? 'Database file, links, double-entry balance, stock ledger and bill payments are consistent.'
          : [r.sqlite !== 'ok' ? `Database: ${r.sqlite}` : '', r.unbalanced_journal_entries ? `${r.unbalanced_journal_entries} unbalanced journal entries` : '', ...r.stock_mismatches, ...r.document_mismatches]
              .filter(Boolean)
              .join('\n'),
      );
    } catch (e) {
      Alert.alert('Check failed', errorMessage(e));
    } finally {
      setChecking(false);
    }
  };

  return (
    <Screen>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <ListItem title={s.business?.name ?? ''} subtitle={s.business?.gstin ? `GSTIN ${s.business.gstin}` : 'Business profile'} right="Edit" onPress={() => s.business && router.push(routes.business(s.business.id))} />
        <ListItem title="Switch business" subtitle={`${s.businesses.length} on this phone`} onPress={() => setSwitcher(true)} />
        <ListItem title="Add another business" onPress={() => router.push(routes.business('new'))} />
      </Card>

      <SectionTitle>Billing</SectionTitle>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <ListItem title="Invoice design & printing" subtitle="Template, paper size, language, colours, signature" onPress={() => router.push(routes.invoiceSettings)} />
        <ListItem title="Bluetooth printer" subtitle="58/80 mm thermal receipt printer" onPress={() => router.push(routes.printer)} />
        <ListItem title="Customers" onPress={() => router.push(routes.parties('customer'))} />
        <ListItem title="Suppliers" onPress={() => router.push(routes.parties('supplier'))} />
        <ListItem title="Expenses" onPress={() => router.push(routes.expenses)} />
        <ListItem title="Import products or parties (CSV)" onPress={() => router.push(routes.importData)} />
      </Card>

      <SectionTitle>Data & security</SectionTitle>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <ListItem title="Backup & restore" subtitle="Encrypted backups with your passphrase" onPress={() => router.push(routes.backup)} />
        <ListItem title="App lock" subtitle={s.pinSet ? 'PIN is on' : 'PIN is off'} onPress={() => router.push(routes.security)} />
        <ListItem title={checking ? 'Checking…' : 'Check data integrity'} subtitle="Verifies the database, books and stock ledger" onPress={() => void integrity()} />
        {s.pinSet ? <ListItem title="Lock now" onPress={() => s.lockNow()} /> : null}
      </Card>

      <SectionTitle>Appearance</SectionTitle>
      <Segmented<ThemePreference> value={pref} onChange={setPref} options={[{ key: 'system', label: 'System' }, { key: 'light', label: 'Light' }, { key: 'dark', label: 'Dark' }]} />

      <Card style={{ marginTop: space.xl }}>
        <T weight="700">Offline & private</T>
        <T size="small" tone="muted">
          All data is stored only on this phone in an encrypted database. The app makes no network requests. Keep regular backups
          off the phone.
        </T>
        <Badge label="Works fully offline" tone="success" />
      </Card>

      <PickerModal
        visible={switcher}
        title="Switch business"
        searchable={false}
        options={s.businesses.map((b) => ({ key: b.id, label: b.name, sub: b.id === s.business?.id ? 'Current' : b.gstin ?? undefined }))}
        onClose={() => setSwitcher(false)}
        onPick={(id) => {
          setSwitcher(false);
          void s.selectBusiness(id);
        }}
      />
    </Screen>
  );
}
