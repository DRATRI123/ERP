/**
 * Record money received from a customer or paid to a supplier, and settle bills with it —
 * oldest first automatically, or bill by bill. Any amount left over stays as an advance.
 * UPI and bank payments are recorded manually: the app does not verify them.
 */
import * as Crypto from 'expo-crypto';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Chips, ErrorBox, Field, KV, Row, Screen, SectionTitle, T, Toggle } from '../components/ui';
import { errorMessage, fieldOf, useEngineQuery } from '../hooks/useEngine';
import type { Party, PaymentMode } from '../models/types';
import { api } from '../services/engine';
import { useSession } from '../state/session';
import { space } from '../theme';
import { formatDate, isValidIsoDate, today } from '../utilities/dates';
import { formatINR, paiseToInput, parseRupees } from '../utilities/money';
import { PartyPicker } from './BillEditor';

export function PaymentScreen() {
  const params = useLocalSearchParams<{ party?: string; direction?: string; document?: string }>();
  const s = useSession();
  const direction = params.direction === 'out' ? 'out' : 'in';
  const [party, setParty] = useState<Party | null>(null);
  const [picker, setPicker] = useState(false);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<PaymentMode>('cash');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState(today());
  const [notes, setNotes] = useState('');
  const [manual, setManual] = useState(!!params.document);
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [field, setField] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const clientRef = useRef(Crypto.randomUUID());

  useEffect(() => {
    if (params.party) void api.parties.get(s.biz, params.party).then(setParty).catch((e) => setError(errorMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.party]);

  const types = direction === 'in' ? ['sales_invoice', 'debit_note'] : ['purchase_invoice', 'credit_note'];
  const open = useEngineQuery(
    () => (party ? api.documents.list(s.biz, { party_id: party.id, doc_types: types, status: 'final', payment_status: 'due', limit: 200 }) : Promise.resolve([])),
    [party?.id, direction],
  );
  const openDocs = useMemo(() => (open.data ?? []).filter((d) => d.balance_due > 0).sort((a, b) => a.doc_date.localeCompare(b.doc_date)), [open.data]);

  // Coming from an invoice: prefill its balance.
  useEffect(() => {
    if (!params.document || !openDocs.length) return;
    const d = openDocs.find((x) => x.id === params.document);
    if (d && !amount) {
      setAmount(paiseToInput(d.balance_due));
      setAlloc({ [d.id]: paiseToInput(d.balance_due) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openDocs, params.document]);

  const amt = parseRupees(amount);
  const allocations = Object.entries(alloc)
    .map(([document_id, v]) => ({ document_id, amount: parseRupees(v) ?? 0 }))
    .filter((a) => a.amount > 0);
  const allocated = allocations.reduce((a, x) => a + x.amount, 0);

  const save = async () => {
    setError(null);
    setField(undefined);
    if (!party) return setError(`Choose the ${direction === 'in' ? 'customer' : 'supplier'}`);
    if (!amt || amt <= 0) return (setError('Enter the amount'), setField('amount'));
    if (!isValidIsoDate(date)) return setError('Date must be YYYY-MM-DD');
    if (manual && allocated > amt) return setError('Settled amounts are more than the payment');
    setBusy(true);
    try {
      await api.payments.record(s.biz, {
        party_id: party.id,
        direction,
        date,
        amount: amt,
        mode,
        reference: reference.trim() || null,
        notes: notes.trim() || null,
        allocations: manual ? allocations : [],
        auto_allocate: !manual,
        client_ref: clientRef.current,
      });
      s.touch();
      router.back();
    } catch (e) {
      setError(errorMessage(e));
      setField(fieldOf(e));
    } finally {
      setBusy(false);
    }
  };

  const modes = s.constants?.payment_modes ?? ['cash', 'upi', 'bank', 'card', 'cheque'];
  return (
    <Screen footer={<Button title={direction === 'in' ? 'Save payment received' : 'Save payment made'} onPress={() => void save()} loading={busy} />}>
      <Stack.Screen options={{ title: direction === 'in' ? 'Payment in' : 'Payment out' }} />
      <ErrorBox message={error && field !== 'amount' ? error : null} />
      <Card onPress={() => setPicker(true)}>
        <T size="small" tone="muted">{direction === 'in' ? 'Received from' : 'Paid to'}</T>
        <T size="title">{party?.name ?? 'Choose…'}</T>
        {party ? <T tone="muted">Balance {formatINR(party.balance)}</T> : null}
      </Card>
      <View style={{ height: space.lg }} />
      <Field label="Amount ₹" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" error={field === 'amount' ? error : null} />
      <Chips label="Mode" value={mode} onChange={setMode} options={modes.map((m) => ({ key: m, label: m.toUpperCase() }))} />
      <Field label={mode === 'upi' ? 'UPI reference (UTR)' : mode === 'cheque' ? 'Cheque number' : 'Reference'} value={reference} onChangeText={setReference} />
      {mode === 'upi' || mode === 'bank' ? <T size="small" tone="muted" style={{ marginBottom: space.md }}>Check that the money has reached your account before saving. The app records the payment; it cannot verify it.</T> : null}
      <Field label="Date" value={date} onChangeText={setDate} error={isValidIsoDate(date) ? null : 'YYYY-MM-DD'} />
      <Field label="Notes" value={notes} onChangeText={setNotes} />

      {party ? (
        <>
          <SectionTitle>Settle bills</SectionTitle>
          <Toggle label="Choose bills myself" hint={manual ? 'Enter how much of each bill this pays' : 'Oldest unpaid bills are settled first; the rest stays as advance'} value={manual} onChange={setManual} />
          {openDocs.length === 0 ? <T tone="muted">No unpaid bills — the amount will be kept as an advance.</T> : null}
          {manual
            ? openDocs.map((d) => (
                <Row key={d.id} style={{ alignItems: 'flex-start' }}>
                  <View style={{ flex: 1.3, paddingTop: space.lg }}>
                    <T weight="600">{d.number}</T>
                    <T size="small" tone="muted">{formatDate(d.doc_date)} · due {formatINR(d.balance_due)}</T>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Field label="Settle ₹" value={alloc[d.id] ?? ''} onChangeText={(v) => setAlloc((a) => ({ ...a, [d.id]: v }))} keyboardType="decimal-pad" />
                  </View>
                </Row>
              ))
            : openDocs.slice(0, 5).map((d) => <KV key={d.id} k={`${d.number} · ${formatDate(d.doc_date)}`} v={formatINR(d.balance_due)} />)}
          {manual && amt ? <KV k="Left as advance" v={formatINR(Math.max(0, amt - allocated))} /> : null}
        </>
      ) : null}
      <PartyPicker visible={picker} kind={direction === 'in' ? 'customer' : 'supplier'} onClose={() => setPicker(false)} onPick={(p) => { setParty(p); setAlloc({}); setPicker(false); }} />
    </Screen>
  );
}
