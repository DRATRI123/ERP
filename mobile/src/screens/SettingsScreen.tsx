import { router } from 'expo-router';
import { useContext, useState } from 'react';
import { Alert } from 'react-native';

import { PickerModal } from '../components/pickers';
import { Badge, Card, ListItem, Screen, SectionTitle, Segmented, T } from '../components/ui';
import { useT } from '../i18n/context';
import { UI_LANG_NAMES, type UiLang } from '../i18n/ui';
import { errorMessage } from '../hooks/useEngine';
import { routes } from '../navigation/routes';
import { api } from '../services/engine';
import { useSession } from '../state/session';
import { space, ThemePreferenceContext, type ThemePreference } from '../theme';

export function SettingsScreen() {
  const s = useSession();
  const { pref, setPref } = useContext(ThemePreferenceContext);
  const { tr, lang, setLang } = useT();
  const [switcher, setSwitcher] = useState(false);
  const [checking, setChecking] = useState(false);

  const integrity = async () => {
    setChecking(true);
    try {
      const r = await api.integrity();
      Alert.alert(
        r.ok ? tr('settings.allPassed') : tr('settings.problems'),
        r.ok
          ? tr('settings.allPassedText')
          : [r.sqlite !== 'ok' ? `Database: ${r.sqlite}` : '', r.unbalanced_journal_entries ? `${r.unbalanced_journal_entries} unbalanced journal entries` : '', ...r.stock_mismatches, ...r.document_mismatches]
              .filter(Boolean)
              .join('\n'),
      );
    } catch (e) {
      Alert.alert(tr('settings.checkFailed'), errorMessage(e));
    } finally {
      setChecking(false);
    }
  };

  return (
    <Screen>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <ListItem title={s.business?.name ?? ''} subtitle={s.business?.gstin ? `GSTIN ${s.business.gstin}` : tr('settings.businessProfile')} right={tr('settings.edit')} onPress={() => s.business && router.push(routes.business(s.business.id))} />
        <ListItem title={tr('settings.switchBusiness')} subtitle={tr('settings.onThisPhone', { count: s.businesses.length })} onPress={() => setSwitcher(true)} />
        <ListItem title={tr('settings.addBusiness')} onPress={() => router.push(routes.business('new'))} />
      </Card>

      <SectionTitle>{tr('settings.billing')}</SectionTitle>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <ListItem title={tr('settings.invoiceDesign')} subtitle={tr('settings.invoiceDesignHint')} onPress={() => router.push(routes.invoiceSettings)} />
        <ListItem title={tr('settings.printer')} subtitle={tr('settings.printerHint')} onPress={() => router.push(routes.printer)} />
        <ListItem title={tr('common.customers')} onPress={() => router.push(routes.parties('customer'))} />
        <ListItem title={tr('common.suppliers')} onPress={() => router.push(routes.parties('supplier'))} />
        <ListItem title={tr('common.expenses')} onPress={() => router.push(routes.expenses)} />
        <ListItem title={tr('settings.import')} onPress={() => router.push(routes.importData)} />
      </Card>

      <SectionTitle>{tr('settings.dataSecurity')}</SectionTitle>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <ListItem title={tr('settings.backup')} subtitle={tr('settings.backupHint')} onPress={() => router.push(routes.backup)} />
        <ListItem title={tr('settings.appLock')} subtitle={tr(s.pinSet ? 'settings.pinOn' : 'settings.pinOff')} onPress={() => router.push(routes.security)} />
        <ListItem title={tr(checking ? 'settings.checking' : 'settings.integrity')} subtitle={tr('settings.integrityHint')} onPress={() => void integrity()} />
        {s.pinSet ? <ListItem title={tr('settings.lockNow')} onPress={() => s.lockNow()} /> : null}
      </Card>

      <SectionTitle>{tr('settings.language')}</SectionTitle>
      <Segmented<UiLang> value={lang} onChange={setLang} options={(Object.keys(UI_LANG_NAMES) as UiLang[]).map((k) => ({ key: k, label: UI_LANG_NAMES[k] }))} />
      <T size="caption" tone="muted" style={{ marginTop: space.xs }}>{tr('settings.languageHint')}</T>

      <SectionTitle>{tr('settings.appearance')}</SectionTitle>
      <Segmented<ThemePreference> value={pref} onChange={setPref} options={[{ key: 'system', label: tr('settings.system') }, { key: 'light', label: tr('settings.light') }, { key: 'dark', label: tr('settings.dark') }]} />

      <Card style={{ marginTop: space.xl }}>
        <T weight="700">{tr('settings.offline')}</T>
        <T size="small" tone="muted">
          {tr('settings.offlineText')}
        </T>
        <Badge label={tr('settings.worksOffline')} tone="success" />
      </Card>

      <PickerModal
        visible={switcher}
        title={tr('settings.switchBusiness')}
        searchable={false}
        options={s.businesses.map((b) => ({ key: b.id, label: b.name, sub: b.id === s.business?.id ? tr('settings.current') : b.gstin ?? undefined }))}
        onClose={() => setSwitcher(false)}
        onPick={(id) => {
          setSwitcher(false);
          void s.selectBusiness(id);
        }}
      />
    </Screen>
  );
}
