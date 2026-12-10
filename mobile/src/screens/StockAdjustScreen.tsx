import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Button, Card, Chips, ErrorBox, Field, Loading, Screen, T } from '../components/ui';
import { errorMessage, useEngineQuery } from '../hooks/useEngine';
import { api } from '../services/engine';
import { useSession } from '../state/session';
import { space } from '../theme';
import { isValidIsoDate, today } from '../utilities/dates';
import { formatQty, parseQty } from '../utilities/money';

/** Manual stock change. The reason is required and kept with the movement and in the books. */
export function StockAdjustScreen() {
  const { product: productId } = useLocalSearchParams<{ product: string }>();
  const s = useSession();
  const product = useEngineQuery(() => api.products.get(s.biz, productId), [productId]);
  const [kind, setKind] = useState<'add' | 'remove' | 'damaged' | 'expired'>('add');
  const [qty, setQty] = useState('');
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const [batch, setBatch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const p = product.data;
  if (!p) return <Loading />;

  const save = async () => {
    const q = parseQty(qty);
    if (!q) return setError('Enter a quantity');
    if (!isValidIsoDate(date)) return setError('Date must be YYYY-MM-DD');
    if (note.trim().length < 3) return setError('Write a reason for the change');
    setBusy(true);
    setError(null);
    try {
      await api.products.adjust(s.biz, {
        product_id: p.id,
        kind: kind === 'add' || kind === 'remove' ? 'adjustment' : kind,
        qty: kind === 'remove' ? -q : q,
        date,
        note: note.trim(),
        batch_no: batch.trim() || undefined,
      });
      s.touch();
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button title="Save adjustment" onPress={() => void save()} loading={busy} />}>
      <Stack.Screen options={{ title: 'Adjust stock' }} />
      <Card style={{ marginBottom: space.lg }}>
        <T weight="700">{p.name}</T>
        <T tone="muted">Current stock {formatQty(p.stock)} {p.unit}</T>
      </Card>
      <ErrorBox message={error} />
      <Chips
        value={kind}
        onChange={setKind}
        options={[
          { key: 'add', label: 'Add stock' },
          { key: 'remove', label: 'Remove stock' },
          { key: 'damaged', label: 'Damaged' },
          { key: 'expired', label: 'Expired' },
        ]}
      />
      <Field label={`Quantity (${p.unit})`} value={qty} onChangeText={setQty} keyboardType="decimal-pad" />
      <Field label="Date" value={date} onChangeText={setDate} />
      <Field label="Batch (optional)" value={batch} onChangeText={setBatch} />
      <Field label="Reason *" value={note} onChangeText={setNote} placeholder="e.g. Physical count on 1 Dec" multiline />
      <T size="small" tone="muted">The change is recorded as a stock movement and posted to the books at average cost. Nothing is overwritten.</T>
    </Screen>
  );
}
