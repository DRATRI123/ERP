/** Customer / supplier: form for new or edit, and for existing ones the balance and ledger. */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { SelectField } from '../components/pickers';
import { Button, Card, Chips, ErrorBox, Field, ListItem, Loading, Row, Screen, SectionTitle, T } from '../components/ui';
import { errorMessage, fieldOf, useEngineQuery } from '../hooks/useEngine';
import type { Party, PartyInput, PartyKind } from '../models/types';
import { routes } from '../navigation/routes';
import { api } from '../services/engine';
import { shareStatement } from '../services/exports';
import { useSession } from '../state/session';
import { space } from '../theme';
import { addDays, formatDate, isValidIsoDate, today } from '../utilities/dates';
import { formatINR, paiseToInput, parseRupees } from '../utilities/money';

export function PartyScreen() {
  const { id, kind } = useLocalSearchParams<{ id: string; kind?: string }>();
  const s = useSession();
  const isNew = id === 'new';
  const q = useEngineQuery(() => (isNew ? Promise.resolve(null) : api.parties.get(s.biz, id)), [id]);
  const [editing, setEditing] = useState(isNew);
  if (!isNew && !q.data) return q.error ? <Screen><ErrorBox message={q.error} /></Screen> : <Loading />;
  if (editing || !q.data) {
    return (
      <Screen>
        <Stack.Screen options={{ title: q.data ? `Edit ${q.data.name}` : kind === 'supplier' ? 'New supplier' : 'New customer' }} />
        <PartyForm
          initial={q.data}
          kind={(kind as PartyKind) || 'customer'}
          onSaved={(p) => {
            s.touch();
            if (isNew) router.replace(routes.party(p.id));
            else setEditing(false);
          }}
        />
      </Screen>
    );
  }
  return <PartyDetail party={q.data} onEdit={() => setEditing(true)} />;
}

function PartyDetail({ party, onEdit }: { party: Party; onEdit: () => void }) {
  const s = useSession();
  const [from, setFrom] = useState(addDays(today(), -90));
  const [to, setTo] = useState(today());
  const valid = isValidIsoDate(from) && isValidIsoDate(to) && from <= to;
  const ledger = useEngineQuery(() => (valid ? api.parties.ledger(s.biz, party.id, from, to) : Promise.resolve(null)), [party.id, from, to, valid]);
  const docs = useEngineQuery(() => api.documents.list(s.biz, { party_id: party.id, limit: 20 }), [party.id]);
  const [error, setError] = useState<string | null>(null);
  const customer = party.kind !== 'supplier';

  const share = async (kind: 'pdf' | 'csv') => {
    if (!ledger.data || !s.business) return;
    try {
      await shareStatement(s.business, party, ledger.data, from, to, kind);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: party.name }} />
      <ErrorBox message={error ?? ledger.error} />
      <Card>
        <T size="small" tone="muted">{party.balance > 0 ? 'Owes you' : party.balance < 0 ? (customer ? 'Advance / you owe' : 'You owe') : 'Settled'}</T>
        <T size="display" tone={party.balance > 0 ? 'warning' : party.balance < 0 ? 'danger' : 'default'}>{formatINR(Math.abs(party.balance))}</T>
        <T tone="muted">{[party.phone, party.email, party.gstin ? `GSTIN ${party.gstin}` : null].filter(Boolean).join(' · ')}</T>
        {party.credit_limit ? <T size="small" tone="muted">Credit limit {formatINR(party.credit_limit)} · {party.credit_days} days</T> : null}
      </Card>
      <View style={{ gap: space.sm, marginTop: space.lg }}>
        <Row gap={space.sm}>
          <Button
            title={customer ? 'New invoice' : 'New purchase'}
            style={{ flex: 1 }}
            onPress={() => router.push(routes.newBill(customer ? 'sales_invoice' : 'purchase_invoice', { party: party.id }))}
          />
          <Button
            title={customer ? 'Receive payment' : 'Make payment'}
            variant="secondary"
            style={{ flex: 1 }}
            onPress={() => router.push(routes.payment({ party: party.id, direction: customer ? 'in' : 'out' }))}
          />
        </Row>
        <Button title="Edit details" variant="ghost" onPress={onEdit} />
      </View>

      <SectionTitle>Statement</SectionTitle>
      <Row>
        <View style={{ flex: 1 }}>
          <Field label="From" value={from} onChangeText={setFrom} error={isValidIsoDate(from) ? null : 'YYYY-MM-DD'} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="To" value={to} onChangeText={setTo} error={valid || !isValidIsoDate(to) ? (isValidIsoDate(to) ? null : 'YYYY-MM-DD') : 'Check the range'} />
        </View>
      </Row>
      <Row gap={space.sm}>
        <Button title="Share PDF" variant="secondary" style={{ flex: 1 }} onPress={() => void share('pdf')} disabled={!ledger.data} />
        <Button title="Share CSV" variant="secondary" style={{ flex: 1 }} onPress={() => void share('csv')} disabled={!ledger.data} />
      </Row>
      {ledger.data ? (
        <Card style={{ padding: 0, overflow: 'hidden', marginTop: space.md }}>
          <ListItem title="Opening balance" right={formatINR(ledger.data.opening)} />
          {ledger.data.rows.map((r, i) => (
            <ListItem
              key={`${r.source_id}-${i}`}
              title={r.narration ?? r.source_type}
              subtitle={formatDate(r.date)}
              right={r.debit ? `+${formatINR(r.debit)}` : `−${formatINR(r.credit)}`}
              rightSub={`bal ${formatINR(r.balance)}`}
              tone={r.debit ? 'default' : 'success'}
              onPress={r.source_type === 'document' && r.source_id ? () => router.push(routes.document(r.source_id!)) : undefined}
            />
          ))}
          <ListItem title="Closing balance" right={formatINR(ledger.data.closing)} />
        </Card>
      ) : null}

      {docs.data?.length ? (
        <>
          <SectionTitle>Recent documents</SectionTitle>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {docs.data.map((d) => (
              <ListItem
                key={d.id}
                title={`${d.title} ${d.number}`}
                subtitle={formatDate(d.doc_date)}
                right={formatINR(d.grand_total)}
                rightSub={d.status === 'cancelled' ? 'Cancelled' : d.balance_due > 0 ? `Due ${formatINR(d.balance_due)}` : null}
                onPress={() => router.push(routes.document(d.id))}
              />
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

export function PartyForm({ initial, kind, onSaved }: { initial: Party | null; kind: PartyKind; onSaved: (p: Party) => void }) {
  const s = useSession();
  const [f, setF] = useState({
    kind: initial?.kind ?? kind,
    name: initial?.name ?? '',
    phone: initial?.phone ?? '',
    email: initial?.email ?? '',
    address: initial?.address ?? '',
    city: initial?.city ?? '',
    state_code: initial?.state_code ?? s.business?.state_code ?? '24',
    pincode: initial?.pincode ?? '',
    gstin: initial?.gstin ?? '',
    customer_type: initial?.customer_type ?? 'retail',
    opening_balance: '',
    opening_side: 'receivable' as 'receivable' | 'payable',
    credit_limit: paiseToInput(initial?.credit_limit || null),
    credit_days: initial?.credit_days ? String(initial.credit_days) : '',
    notes: initial?.notes ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [field, setField] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const err = (k: string) => (field === k ? error : null);

  const save = async () => {
    setError(null);
    setField(undefined);
    const ob = f.opening_balance.trim() ? parseRupees(f.opening_balance) : 0;
    const cl = f.credit_limit.trim() ? parseRupees(f.credit_limit) : 0;
    if (ob === null || ob < 0) return (setError('Enter the opening balance as a positive amount'), setField('opening_balance'));
    if (cl === null || cl < 0) return (setError('Enter a valid credit limit'), setField('credit_limit'));
    const input: PartyInput = {
      kind: f.kind,
      name: f.name.trim(),
      phone: f.phone.trim() || null,
      email: f.email.trim() || null,
      address: f.address.trim() || null,
      city: f.city.trim() || null,
      state_code: f.state_code || null,
      pincode: f.pincode.trim() || null,
      gstin: f.gstin.trim().toUpperCase() || null,
      customer_type: f.customer_type,
      credit_limit: cl,
      credit_days: Number.parseInt(f.credit_days || '0', 10) || 0,
      notes: f.notes.trim() || null,
      ...(initial ? {} : { opening_balance: f.opening_side === 'receivable' ? ob : -ob }),
    };
    setBusy(true);
    try {
      const p = initial ? await api.parties.update(s.biz, initial.id, input) : await api.parties.create(s.biz, input);
      onSaved(p);
    } catch (e) {
      setError(errorMessage(e));
      setField(fieldOf(e));
    } finally {
      setBusy(false);
    }
  };

  const states = (s.constants?.states ?? []).map((x) => ({ key: x.code, label: `${x.name} (${x.code})` }));
  return (
    <View>
      <ErrorBox message={error && !field ? error : null} />
      <Chips value={f.kind} onChange={(k) => set('kind', k)} options={[{ key: 'customer', label: 'Customer' }, { key: 'supplier', label: 'Supplier' }, { key: 'both', label: 'Both' }]} />
      <Field label="Name *" value={f.name} onChangeText={(v) => set('name', v)} error={err('name')} />
      <Field label="Phone" value={f.phone} onChangeText={(v) => set('phone', v)} keyboardType="phone-pad" error={err('phone')} />
      <Field label="Email" value={f.email} onChangeText={(v) => set('email', v)} keyboardType="email-address" autoCapitalize="none" error={err('email')} />
      <Field label="GSTIN" value={f.gstin} onChangeText={(v) => set('gstin', v.toUpperCase())} autoCapitalize="characters" maxLength={15} error={err('gstin')} hint="Sets the state for place of supply" />
      <Field label="Address" value={f.address} onChangeText={(v) => set('address', v)} multiline />
      <Row>
        <View style={{ flex: 1 }}>
          <Field label="City" value={f.city} onChangeText={(v) => set('city', v)} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="PIN code" value={f.pincode} onChangeText={(v) => set('pincode', v)} keyboardType="number-pad" maxLength={6} error={err('pincode')} />
        </View>
      </Row>
      <SelectField label="State" value={f.state_code} options={states} onChange={(k) => set('state_code', k)} error={err('state_code')} />
      {f.kind !== 'supplier' ? (
        <>
          <Chips label="Pricing" value={f.customer_type} onChange={(k) => set('customer_type', k)} options={[{ key: 'retail', label: 'Retail' }, { key: 'wholesale', label: 'Wholesale' }]} />
          <Row>
            <View style={{ flex: 1 }}>
              <Field label="Credit limit ₹" value={f.credit_limit} onChangeText={(v) => set('credit_limit', v)} keyboardType="decimal-pad" error={err('credit_limit')} hint="0 = no limit" />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Credit days" value={f.credit_days} onChangeText={(v) => set('credit_days', v.replace(/\D/g, ''))} keyboardType="number-pad" />
            </View>
          </Row>
        </>
      ) : null}
      {!initial ? (
        <>
          <Field label="Opening balance ₹" value={f.opening_balance} onChangeText={(v) => set('opening_balance', v)} keyboardType="decimal-pad" error={err('opening_balance')} />
          <Chips value={f.opening_side} onChange={(k) => set('opening_side', k)} options={[{ key: 'receivable', label: 'They owe me' }, { key: 'payable', label: 'I owe them' }]} />
        </>
      ) : null}
      <Field label="Notes" value={f.notes} onChangeText={(v) => set('notes', v)} multiline />
      <Button title={initial ? 'Save' : 'Add'} onPress={() => void save()} loading={busy} />
    </View>
  );
}
