import { Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { Button, Card, Chips, ErrorBox, Field, ListItem, Screen, SectionTitle, T } from '../components/ui';
import { errorMessage, useEngineQuery } from '../hooks/useEngine';
import type { PaymentMode } from '../models/types';
import { api } from '../services/engine';
import { useSession } from '../state/session';
import { space } from '../theme';
import { formatDate, isValidIsoDate, today } from '../utilities/dates';
import { formatINR, parseRupees } from '../utilities/money';

export function ExpensesScreen() {
  const s = useSession();
  const cats = s.constants?.expense_categories ?? [{ key: 'other', name: 'Other expenses' }];
  const [category, setCategory] = useState(cats[0].key);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<PaymentMode>('cash');
  const [date, setDate] = useState(today());
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useEngineQuery(() => api.expenses.list(s.biz, { limit: 100 }), []);

  const save = async () => {
    const amt = parseRupees(amount);
    if (!amt || amt <= 0) return setError('Enter the amount');
    if (!isValidIsoDate(date)) return setError('Date must be YYYY-MM-DD');
    setBusy(true);
    setError(null);
    try {
      await api.expenses.create(s.biz, { date, category, amount: amt, mode, notes: notes.trim() || undefined });
      setAmount('');
      setNotes('');
      s.touch();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const name = (k: string) => cats.find((c) => c.key === k)?.name ?? k;
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Expenses' }} />
      <Card>
        <ErrorBox message={error} />
        <Chips value={category} onChange={setCategory} options={cats.map((c) => ({ key: c.key, label: c.name }))} />
        <Field label="Amount ₹" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
        <Chips label="Paid by" value={mode} onChange={setMode} options={(['cash', 'upi', 'bank', 'card'] as PaymentMode[]).map((m) => ({ key: m, label: m.toUpperCase() }))} />
        <Field label="Date" value={date} onChangeText={setDate} />
        <Field label="Notes" value={notes} onChangeText={setNotes} />
        <Button title="Add expense" onPress={() => void save()} loading={busy} />
      </Card>
      <SectionTitle>Recent expenses</SectionTitle>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {(list.data ?? []).map((e) => (
          <ListItem
            key={e.id}
            title={name(e.category)}
            subtitle={`${formatDate(e.date)} · ${e.mode.toUpperCase()}${e.notes ? ` · ${e.notes}` : ''}${e.status === 'void' ? ' · VOID' : ''}`}
            right={formatINR(e.amount)}
            tone={e.status === 'void' ? 'muted' : undefined}
            onPress={
              e.status === 'active'
                ? () =>
                    Alert.alert('Void expense?', 'The expense is reversed in the books and kept in history.', [
                      { text: 'Keep' },
                      { text: 'Void', style: 'destructive', onPress: () => void api.expenses.void(s.biz, e.id, 'Voided by user').then(() => s.touch()).catch((x) => setError(errorMessage(x))) },
                    ])
                : undefined
            }
          />
        ))}
        {list.data?.length === 0 ? <View style={{ padding: space.lg }}><T tone="muted">No expenses yet</T></View> : null}
      </Card>
    </Screen>
  );
}
