/** Invoice design: template, paper, language, accent colour, QR, signature, footer — with a preview. */
import * as DocumentPicker from 'expo-document-picker';
import * as Print from 'expo-print';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';

import { Button, Card, Chips, ErrorBox, Field, Loading, Row, Screen, SectionTitle, T, Toggle } from '../components/ui';
import { databasePath } from '../database/keystore';
import { errorMessage } from '../hooks/useEngine';
import { LANGUAGE_NAMES, type InvoiceLang } from '../i18n/invoice';
import { api } from '../services/engine';
import { importIntoApp, toUri } from '../services/files';
import { PAPER_NAMES, TEMPLATE_NAMES, type InvoicePrefs } from '../services/invoiceHtml';
import { buildInvoiceHtml } from '../services/pdf';
import { loadInvoicePrefs, saveInvoicePrefs } from '../services/prefs';
import { useSession } from '../state/session';
import { radius, space } from '../theme';

const ACCENTS = ['#1F5EFF', '#0F8A5F', '#7C3AED', '#C8322B', '#B45309', '#0E7490', '#111827'];

export function InvoiceSettingsScreen() {
  const s = useSession();
  const [prefs, setPrefs] = useState<InvoicePrefs | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (s.business) void loadInvoicePrefs(s.business.id).then(setPrefs).catch((e) => setError(errorMessage(e)));
  }, [s.business]);

  if (!prefs || !s.business) return <Loading />;
  const set = <K extends keyof InvoicePrefs>(k: K, v: InvoicePrefs[K]) => {
    setSaved(false);
    setPrefs((p) => (p ? { ...p, [k]: v } : p));
  };

  const save = async () => {
    try {
      await saveInvoicePrefs(s.business!.id, prefs);
      setSaved(true);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const pickSignature = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['image/png', 'image/jpeg', 'image/webp'], copyToCacheDirectory: true });
    if (r.canceled || !r.assets[0]) return;
    const ext = (r.assets[0].name.split('.').pop() ?? 'png').toLowerCase();
    const dir = databasePath().replace(/\/data\/billing\.db$/, '/images');
    set('signaturePath', importIntoApp(r.assets[0].uri, dir, `signature-${s.business!.id}-${Date.now()}.${ext}`));
  };

  /** Preview with the latest invoice, or tell the user to make one first. */
  const preview = async () => {
    setBusy(true);
    setError(null);
    try {
      const [latest] = await api.documents.list(s.biz, { doc_types: ['sales_invoice'], limit: 1 });
      if (!latest) throw new Error('Create an invoice first; the preview uses your latest invoice.');
      const doc = await api.documents.get(s.biz, latest.id);
      await Print.printAsync({ html: await buildInvoiceHtml(doc, s.business!, prefs) });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button title={saved ? 'Saved' : 'Save'} onPress={() => void save()} disabled={saved} />}>
      <Stack.Screen options={{ title: 'Invoice design' }} />
      <ErrorBox message={error} />
      <Chips label="Template" value={prefs.template} onChange={(k) => set('template', k)} options={Object.entries(TEMPLATE_NAMES).map(([key, label]) => ({ key: key as InvoicePrefs['template'], label }))} />
      <Chips label="Paper" value={prefs.paper} onChange={(k) => set('paper', k)} options={Object.entries(PAPER_NAMES).map(([key, label]) => ({ key: key as InvoicePrefs['paper'], label }))} />
      <Chips label="Language on invoice" value={prefs.language} onChange={(k) => set('language', k)} options={Object.entries(LANGUAGE_NAMES).map(([key, label]) => ({ key: key as InvoiceLang, label }))} />
      <T size="small" tone="muted" style={{ marginBottom: space.sm }}>Accent colour</T>
      <Row style={{ flexWrap: 'wrap', marginBottom: space.md }} gap={space.sm}>
        {ACCENTS.map((a) => (
          <Pressable
            key={a}
            accessibilityRole="radio"
            accessibilityLabel={`Colour ${a}`}
            accessibilityState={{ checked: prefs.accent === a }}
            onPress={() => set('accent', a)}
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: a, borderWidth: prefs.accent === a ? 4 : 0, borderColor: '#FFFFFF', elevation: prefs.accent === a ? 4 : 0 }}
          />
        ))}
      </Row>
      <Toggle label="Show UPI QR for the amount due" hint={s.business.upi_id ? `UPI ID ${s.business.upi_id}` : 'Add your UPI ID in the business profile'} value={prefs.showUpiQr} onChange={(v) => set('showUpiQr', v)} />
      <Toggle label="Show signature" value={prefs.showSignature} onChange={(v) => set('showSignature', v)} />
      {prefs.showSignature ? (
        <Card style={{ marginBottom: space.md }}>
          {prefs.signaturePath ? <Image source={{ uri: toUri(prefs.signaturePath) }} style={{ height: 60, resizeMode: 'contain', borderRadius: radius.sm }} accessibilityLabel="Signature" /> : <T tone="muted">No signature image</T>}
          <Row style={{ marginTop: space.sm }}>
            <Button title={prefs.signaturePath ? 'Change' : 'Add signature image'} variant="secondary" onPress={() => void pickSignature()} />
            {prefs.signaturePath ? <Button title="Remove" variant="ghost" onPress={() => set('signaturePath', null)} /> : null}
          </Row>
        </Card>
      ) : null}
      <Field label="Footer line" value={prefs.footer} onChangeText={(v) => set('footer', v)} placeholder="Thank you for your business" />
      <SectionTitle>Preview</SectionTitle>
      <View>
        <Button title="Preview with latest invoice" variant="secondary" onPress={() => void preview()} loading={busy} />
        <T size="small" tone="muted" style={{ marginTop: space.sm }}>Opens the print preview. Thermal sizes print through any installed Android print service for your printer.</T>
      </View>
    </Screen>
  );
}
