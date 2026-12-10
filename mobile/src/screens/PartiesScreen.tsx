import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, TextInput, View } from 'react-native';

import { Button, Empty, ErrorBox, ListItem, Row, Toggle } from '../components/ui';
import { useEngineQuery } from '../hooks/useEngine';
import { routes } from '../navigation/routes';
import { api } from '../services/engine';
import { useSession } from '../state/session';
import { font, radius, space, touch, useTheme } from '../theme';
import { formatINR } from '../utilities/money';

export function PartiesScreen() {
  const { kind: k } = useLocalSearchParams<{ kind?: string }>();
  const kind = k === 'supplier' ? 'supplier' : 'customer';
  const s = useSession();
  const { c } = useTheme();
  const [search, setSearch] = useState('');
  const [outstanding, setOutstanding] = useState(false);
  const [limit, setLimit] = useState(60);
  const { data, error, loading } = useEngineQuery(
    () => api.parties.list(s.biz, { kind, search: search.trim() || undefined, only_outstanding: outstanding, limit }),
    [kind, search, outstanding, limit],
  );
  return (
    <>
      <Stack.Screen options={{ title: kind === 'customer' ? 'Customers' : 'Suppliers' }} />
      <FlatList
        style={{ flex: 1, backgroundColor: c.background }}
        data={data ?? []}
        keyExtractor={(p) => p.id}
        ListHeaderComponent={
          <View style={{ padding: space.lg, gap: space.md }}>
            <Row gap={space.sm}>
              <Button title={`Add ${kind}`} onPress={() => router.push(routes.party('new', kind))} style={{ flex: 1 }} />
              <Button title="Import" variant="secondary" onPress={() => router.push(routes.importData)} />
            </Row>
            <TextInput
              accessibilityLabel="Search"
              placeholder="Search name, phone, GSTIN"
              placeholderTextColor={c.textMuted}
              value={search}
              onChangeText={setSearch}
              style={{ minHeight: touch, borderWidth: 1, borderColor: c.border, borderRadius: radius.md, paddingHorizontal: space.md, color: c.text, backgroundColor: c.surface, fontSize: font.bodyLarge }}
            />
            <Toggle label="Only with a balance" value={outstanding} onChange={setOutstanding} />
            <ErrorBox message={error} />
          </View>
        }
        onEndReached={() => data && data.length >= limit && setLimit((l) => l + 60)}
        renderItem={({ item: p }) => (
          <ListItem
            title={p.name}
            subtitle={[p.phone, p.city, p.gstin].filter(Boolean).join(' · ') || null}
            right={p.balance ? formatINR(Math.abs(p.balance)) : '—'}
            rightSub={p.balance > 0 ? 'owes you' : p.balance < 0 ? (kind === 'customer' ? 'advance' : 'you owe') : null}
            tone={p.balance > 0 ? 'warning' : p.balance < 0 ? 'danger' : undefined}
            onPress={() => router.push(routes.party(p.id))}
          />
        )}
        ListEmptyComponent={loading ? undefined : <Empty title={`No ${kind}s yet`} />}
      />
    </>
  );
}
