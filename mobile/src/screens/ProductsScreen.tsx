import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, FlatList, TextInput, View } from 'react-native';

import { Button, Empty, ErrorBox, ListItem, Row, Segmented } from '../components/ui';
import { errorMessage, useEngineQuery } from '../hooks/useEngine';
import { routes } from '../navigation/routes';
import { api } from '../services/engine';
import { onNextScan } from '../state/scan';
import { useSession } from '../state/session';
import { font, radius, space, touch, useTheme } from '../theme';
import { formatINR, formatQty } from '../utilities/money';

type Filter = 'all' | 'low' | 'goods' | 'service' | 'archived';
const PAGE = 60;

export function ProductsScreen() {
  const s = useSession();
  const { c } = useTheme();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [limit, setLimit] = useState(PAGE);
  const { data, error, loading } = useEngineQuery(
    () =>
      api.products.list(s.biz, {
        search: search.trim() || undefined,
        low_stock_only: filter === 'low',
        kind: filter === 'goods' || filter === 'service' ? filter : undefined,
        include_archived: filter === 'archived',
        limit,
      }),
    [s.business?.id, search, filter, limit],
  );
  const shown = filter === 'archived' ? (data ?? []).filter((p) => p.archived_at) : data ?? [];

  const scan = () => {
    onNextScan(async (code) => {
      try {
        const p = await api.products.findByCode(s.biz, code);
        if (p) router.push(routes.product(p.id));
        else Alert.alert('Not found', `No product has the code ${code}.`, [{ text: 'OK' }, { text: 'Add product', onPress: () => router.push(routes.product('new')) }]);
      } catch (e) {
        Alert.alert('Scan failed', errorMessage(e));
      }
    });
    router.push(routes.scan);
  };

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={{ paddingBottom: 140 }}
      data={shown}
      keyExtractor={(p) => p.id}
      ListHeaderComponent={
        <View style={{ padding: space.lg, gap: space.md }}>
          <Row gap={space.sm}>
            <Button title="Add product" onPress={() => router.push(routes.product('new'))} style={{ flex: 1 }} />
            <Button title="Scan" variant="secondary" onPress={scan} />
            <Button title="Import" variant="secondary" onPress={() => router.push(routes.importData)} />
          </Row>
          <TextInput
            accessibilityLabel="Search products"
            placeholder="Search name, SKU, barcode, HSN"
            placeholderTextColor={c.textMuted}
            value={search}
            onChangeText={(t) => { setSearch(t); setLimit(PAGE); }}
            style={{ minHeight: touch, borderWidth: 1, borderColor: c.border, borderRadius: radius.md, paddingHorizontal: space.md, color: c.text, backgroundColor: c.surface, fontSize: font.bodyLarge }}
          />
          <Segmented
            value={filter}
            onChange={(f) => { setFilter(f); setLimit(PAGE); }}
            options={[
              { key: 'all', label: 'All' },
              { key: 'low', label: 'Low stock' },
              { key: 'goods', label: 'Goods' },
              { key: 'service', label: 'Services' },
              { key: 'archived', label: 'Archived' },
            ]}
          />
          <ErrorBox message={error} />
        </View>
      }
      onEndReachedThreshold={0.4}
      onEndReached={() => {
        if (data && data.length >= limit) setLimit((l) => l + PAGE);
      }}
      renderItem={({ item: p }) => (
        <ListItem
          title={p.name}
          subtitle={[p.category, p.sku, p.barcode, p.hsn_sac ? `HSN ${p.hsn_sac}` : null].filter(Boolean).join(' · ') || null}
          right={formatINR(p.selling_price)}
          rightSub={p.track_stock ? `${formatQty(p.stock)} ${p.unit}${p.low_stock ? ' · low' : ''}` : p.kind === 'service' ? 'Service' : 'No stock tracking'}
          tone={p.low_stock ? 'danger' : undefined}
          onPress={() => router.push(routes.product(p.id))}
        />
      )}
      ListEmptyComponent={loading ? undefined : <Empty title={search ? 'No matches' : 'No products yet'} message="Add products one by one or import a CSV file." />}
    />
  );
}
