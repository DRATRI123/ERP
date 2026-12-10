/** Create or edit a business profile. Validation (GSTIN checksum, PAN, state) is the engine's. */
import * as DocumentPicker from 'expo-document-picker';
import { useState } from 'react';
import { Image, View } from 'react-native';

import { SelectField } from '../components/pickers';
import { Button, Chips, ErrorBox, Field, Row, SectionTitle, T, Toggle } from '../components/ui';
import { databasePath } from '../database/keystore';
import { errorMessage, fieldOf } from '../hooks/useEngine';
import type { Business, BusinessInput } from '../models/types';
import { api } from '../services/engine';
import { importIntoApp, toUri } from '../services/files';
import { useSession } from '../state/session';
import { space } from '../theme';

const blank = (s: string) => (s.trim() ? s.trim() : null);

export function BusinessForm({ initial, onSaved }: { initial?: Business; onSaved: (b: Business) => void | Promise<void> }) {
  const { constants } = useSession();
  const [f, setF] = useState({
    name: initial?.name ?? '',
    owner_name: initial?.owner_name ?? '',
    phone: initial?.phone ?? '',
    email: initial?.email ?? '',
    address: initial?.address ?? '',
    city: initial?.city ?? '',
    pincode: initial?.pincode ?? '',
    state_code: initial?.state_code ?? '24',
    gst_scheme: initial?.gst_scheme ?? ('unregistered' as Business['gst_scheme']),
    gstin: initial?.gstin ?? '',
    pan: initial?.pan ?? '',
    category: initial?.category ?? 'Retail',
    invoice_prefix: initial?.invoice_prefix ?? 'INV',
    number_format: initial?.number_format ?? '',
    payment_terms_days: String(initial?.payment_terms_days ?? 0),
    upi_id: initial?.upi_id ?? '',
    terms: initial?.terms ?? '',
    prices_include_tax: initial?.prices_include_tax ?? true,
    round_off: initial?.round_off ?? true,
    allow_negative_stock: initial?.allow_negative_stock ?? false,
    logo_path: initial?.logo_path ?? null,
  });
  const [error, setError] = useState<string | null>(null);
  const [field, setField] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const err = (k: string) => (field === k ? error : null);

  const pickLogo = async () => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['image/png', 'image/jpeg', 'image/webp'], copyToCacheDirectory: true });
    if (r.canceled || !r.assets[0]) return;
    const a = r.assets[0];
    const ext = (a.name.split('.').pop() ?? 'png').toLowerCase();
    const dir = databasePath().replace(/\/data\/billing\.db$/, '/images');
    set('logo_path', importIntoApp(a.uri, dir, `logo-${Date.now()}.${ext}`));
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    setField(undefined);
    try {
      const input: BusinessInput = {
        name: f.name.trim(),
        owner_name: blank(f.owner_name),
        phone: blank(f.phone),
        email: blank(f.email),
        address: blank(f.address),
        city: blank(f.city),
        pincode: blank(f.pincode),
        state_code: f.state_code,
        gst_scheme: f.gst_scheme,
        gstin: f.gst_scheme === 'unregistered' ? null : blank(f.gstin.toUpperCase()),
        pan: blank(f.pan.toUpperCase()),
        category: f.category,
        invoice_prefix: f.invoice_prefix.trim() || 'INV',
        number_format: f.number_format.trim() || undefined,
        payment_terms_days: Number.parseInt(f.payment_terms_days || '0', 10) || 0,
        upi_id: blank(f.upi_id),
        terms: blank(f.terms),
        prices_include_tax: f.prices_include_tax,
        round_off: f.round_off,
        allow_negative_stock: f.allow_negative_stock,
        logo_path: f.logo_path,
      };
      const b = initial ? await api.business.update({ business_id: initial.id }, input) : await api.business.create(input);
      await onSaved(b);
    } catch (e) {
      setError(errorMessage(e));
      setField(fieldOf(e));
    } finally {
      setBusy(false);
    }
  };

  const states = (constants?.states ?? []).map((s) => ({ key: s.code, label: `${s.name} (${s.code})` }));
  return (
    <View>
      <ErrorBox message={error && !field ? error : null} />
      <Field label="Business name *" value={f.name} onChangeText={(v) => set('name', v)} error={err('name')} />
      <Field label="Owner name" value={f.owner_name} onChangeText={(v) => set('owner_name', v)} />
      <Field label="Phone" value={f.phone} onChangeText={(v) => set('phone', v)} keyboardType="phone-pad" error={err('phone')} />
      <Field label="Email" value={f.email} onChangeText={(v) => set('email', v)} keyboardType="email-address" autoCapitalize="none" error={err('email')} />
      <Field label="Address" value={f.address} onChangeText={(v) => set('address', v)} multiline />
      <Row>
        <View style={{ flex: 1 }}>
          <Field label="City" value={f.city} onChangeText={(v) => set('city', v)} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="PIN code" value={f.pincode} onChangeText={(v) => set('pincode', v)} keyboardType="number-pad" maxLength={6} error={err('pincode')} />
        </View>
      </Row>
      <SelectField label="State *" value={f.state_code} options={states} onChange={(k) => set('state_code', k)} error={err('state_code')} />
      <SelectField
        label="Business type"
        value={f.category}
        options={(constants?.business_categories ?? ['Retail']).map((c) => ({ key: c, label: c }))}
        onChange={(k) => set('category', k)}
        searchable={false}
      />

      <SectionTitle>GST</SectionTitle>
      <Chips
        label="Registration"
        value={f.gst_scheme}
        onChange={(k) => set('gst_scheme', k)}
        options={[
          { key: 'unregistered', label: 'Not registered' },
          { key: 'regular', label: 'Regular' },
          { key: 'composition', label: 'Composition' },
        ]}
      />
      {f.gst_scheme !== 'unregistered' ? (
        <Field label="GSTIN *" value={f.gstin} onChangeText={(v) => set('gstin', v.toUpperCase())} autoCapitalize="characters" maxLength={15} error={err('gstin')} hint="Checked with the GSTIN check digit; must match the state" />
      ) : (
        <T size="small" tone="muted" style={{ marginBottom: space.md }}>Unregistered and composition businesses issue a Bill of Supply without GST.</T>
      )}
      <Field label="PAN" value={f.pan} onChangeText={(v) => set('pan', v.toUpperCase())} autoCapitalize="characters" maxLength={10} error={err('pan')} />
      <Toggle label="Prices include GST" hint="Default for new bills; each line can differ" value={f.prices_include_tax} onChange={(v) => set('prices_include_tax', v)} />
      <Toggle label="Round off bill totals to the rupee" value={f.round_off} onChange={(v) => set('round_off', v)} />

      <SectionTitle>Invoices</SectionTitle>
      <Field label="Invoice prefix" value={f.invoice_prefix} onChangeText={(v) => set('invoice_prefix', v)} autoCapitalize="characters" error={err('invoice_prefix')} />
      <Field
        label="Number format (optional)"
        value={f.number_format}
        onChangeText={(v) => set('number_format', v)}
        autoCapitalize="none"
        placeholder="{prefix}/{fy}/{seq:4}"
        hint="Tokens: {prefix} {fy} {yyyy} {yy} {mm} {seq} {seq:4}"
        error={err('number_format')}
      />
      <Field label="Payment terms (days)" value={f.payment_terms_days} onChangeText={(v) => set('payment_terms_days', v.replace(/\D/g, ''))} keyboardType="number-pad" />
      <Field label="UPI ID for QR on invoices" value={f.upi_id} onChangeText={(v) => set('upi_id', v.trim())} autoCapitalize="none" placeholder="shop@upi" error={err('upi_id')} />
      <Field label="Terms printed on invoices" value={f.terms} onChangeText={(v) => set('terms', v)} multiline />
      <Toggle label="Allow selling below zero stock" hint="Off: the bill is refused when stock is short" value={f.allow_negative_stock} onChange={(v) => set('allow_negative_stock', v)} />
      <Row style={{ marginVertical: space.md }}>
        {f.logo_path ? <Image source={{ uri: toUri(f.logo_path) }} style={{ width: 56, height: 56, borderRadius: 8 }} accessibilityLabel="Logo" /> : null}
        <Button title={f.logo_path ? 'Change logo' : 'Add logo'} variant="secondary" onPress={() => void pickLogo()} />
        {f.logo_path ? <Button title="Remove" variant="ghost" onPress={() => set('logo_path', null)} /> : null}
      </Row>
      <Button title={initial ? 'Save changes' : 'Create business'} onPress={() => void save()} loading={busy} style={{ marginTop: space.md }} />
    </View>
  );
}
