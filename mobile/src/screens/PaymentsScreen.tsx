import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, FlatList, View } from 'react-native';

import { Button, Empty, ErrorBox, ListItem, Row, Segmented } from '../components/ui';
import { errorMessage, useEngineQuery } from '../hooks/useEngine';
import { routes } from '../navigation/routes';
import { api } from '../services/engine';
import { useSession } from '../state/session';
import { space, useTheme } from '../theme';
import { formatDate } from '../utilities/dates';
import { formatINR } from '../utilities/money';

export function PaymentsScreen() {
  const s = useSession();
  const { c } = useTheme();
  const [dir, setDir] = useState<'all' | 'in' | 'out'>('all');
  const [error, setError] = useState<string | null>(null);
  const { data, error: loadError } = useEngineQuery(() => api.payments.list(s.biz, { direction: dir === 'all' ? undefined : dir, limit: 200 }), [dir]);
  return (
    <>
      <Stack.Screen options={{ title: 'Payments' }} />
      <FlatList
        style={{ flex: 1, backgroundColor: c.background }}
        data={data ?? []}
        keyExtractor={(p) => p.id}
        ListHeaderComponent={
          <View style={{ padding: space.lg, gap: space.md }}>
            <Row gap={space.sm}>
              <Button title="Payment in" style={{ flex: 1 }} onPress={() => router.push(routes.payment({ direction: 'in' }))} />
              <Button title="Payment out" variant="secondary" style={{ flex: 1 }} onPress={() => router.push(routes.payment({ direction: 'out' }))} />
            </Row>
            <Segmented value={dir} onChange={setDir} options={[{ key: 'all', label: 'All' }, { key: 'in', label: 'Received' }, { key: 'out', label: 'Paid' }]} />
            <ErrorBox message={error ?? loadError} />
          </View>
        }
        renderItem={({ item: p }) => (
          <ListItem
            title={p.party_name ?? (p.direction === 'in' ? 'Received' : 'Paid')}
            subtitle={`${formatDate(p.date)} · ${p.mode.toUpperCase()}${p.reference ? ` · ${p.reference}` : ''}${p.status === 'void' ? ' · VOID' : ''}${p.unallocated > 0 && p.status === 'active' ? ` · ${formatINR(p.unallocated)} unallocated` : ''}`}
            right={`${p.direction === 'in' ? '+' : '−'}${formatINR(p.amount)}`}
            tone={p.status === 'void' ? 'muted' : p.direction === 'in' ? 'success' : 'danger'}
            onPress={() => {
              const lines = p.allocations.map((a) => `${a.number}: ${formatINR(a.amount)}${a.released ? ' (released)' : ''}`).join('\n') || 'Not allocated to any bill';
              Alert.alert(`${formatINR(p.amount)} · ${p.mode.toUpperCase()}`, lines, [
                { text: 'Close' },
                ...(p.status === 'active'
                  ? [{
                      text: 'Void',
                      style: 'destructive' as const,
                      onPress: () =>
                        void api.payments
                          .void(s.biz, p.id, 'Voided by user')
                          .then(() => s.touch())
                          .catch((e) => setError(errorMessage(e))),
                    }]
                  : []),
              ]);
            }}
          />
        )}
        ListEmptyComponent={<Empty title="No payments yet" />}
      />
    </>
  );
}
