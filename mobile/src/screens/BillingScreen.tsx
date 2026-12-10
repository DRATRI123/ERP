import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, TextInput, View } from 'react-native';

import { Badge, Button, Empty, ErrorBox, ListItem, Row, Segmented, T } from '../components/ui';
import { useEngineQuery } from '../hooks/useEngine';
import { DOC_TYPE_NAMES } from '../i18n/invoice';
import type { BillDocument, DocType } from '../models/types';
import { routes } from '../navigation/routes';
import { api } from '../services/engine';
import { useSession } from '../state/session';
import { font, radius, space, touch, useTheme } from '../theme';
import { formatDate } from '../utilities/dates';
import { formatINR } from '../utilities/money';

type Filter = 'sales' | 'returns' | 'quotes' | 'challans' | 'purchases' | 'orders';
const FILTERS: { key: Filter; label: string; types: DocType[] }[] = [
  { key: 'sales', label: 'Sales', types: ['sales_invoice'] },
  { key: 'quotes', label: 'Estimates & quotes', types: ['estimate', 'quotation', 'proforma'] },
  { key: 'challans', label: 'Challans', types: ['delivery_challan'] },
  { key: 'returns', label: 'Returns', types: ['credit_note', 'debit_note'] },
  { key: 'purchases', label: 'Purchases', types: ['purchase_invoice'] },
  { key: 'orders', label: 'Purchase orders', types: ['purchase_order'] },
];
const PAGE = 50;

export function statusBadge(d: Pick<BillDocument, 'status' | 'payment_status'>) {
  if (d.status === 'cancelled') return <Badge label="Cancelled" tone="danger" />;
  if (d.payment_status === 'paid') return <Badge label="Paid" tone="success" />;
  if (d.payment_status === 'partial') return <Badge label="Part paid" tone="warning" />;
  if (d.payment_status === 'unpaid') return <Badge label="Unpaid" tone="danger" />;
  return null;
}

export function BillingScreen() {
  const s = useSession();
  const { c } = useTheme();
  const [filter, setFilter] = useState<Filter>('sales');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const types = FILTERS.find((f) => f.key === filter)!.types;
  const { data, error, loading } = useEngineQuery(
    () => api.documents.list(s.biz, { doc_types: types, search: search.trim() || undefined, limit }),
    [s.business?.id, filter, search, limit],
  );

  const header = (
    <View style={{ padding: space.lg, gap: space.md }}>
      <Row style={{ flexWrap: 'wrap' }} gap={space.sm}>
        <Button title="New sale" onPress={() => router.push(routes.newBill('sales_invoice'))} style={{ flexGrow: 1 }} />
        <Button title="Purchase" variant="secondary" onPress={() => router.push(routes.newBill('purchase_invoice'))} style={{ flexGrow: 1 }} />
      </Row>
      <Row style={{ flexWrap: 'wrap' }} gap={space.sm}>
        <Button title="Payment in" variant="secondary" onPress={() => router.push(routes.payment({ direction: 'in' }))} style={{ flexGrow: 1 }} />
        <Button title="Payment out" variant="secondary" onPress={() => router.push(routes.payment({ direction: 'out' }))} style={{ flexGrow: 1 }} />
        <Button title="Expense" variant="secondary" onPress={() => router.push(routes.expenses)} style={{ flexGrow: 1 }} />
      </Row>
      <Row style={{ flexWrap: 'wrap' }} gap={space.sm}>
        <Button title="Customers" variant="ghost" onPress={() => router.push(routes.parties('customer'))} />
        <Button title="Suppliers" variant="ghost" onPress={() => router.push(routes.parties('supplier'))} />
        <Button title="Payments" variant="ghost" onPress={() => router.push(routes.payments)} />
        <Button title="Estimate / quotation" variant="ghost" onPress={() => router.push(routes.newBill('estimate'))} />
        <Button title="Delivery challan" variant="ghost" onPress={() => router.push(routes.newBill('delivery_challan'))} />
        <Button title="Purchase order" variant="ghost" onPress={() => router.push(routes.newBill('purchase_order'))} />
      </Row>
      <Segmented options={FILTERS} value={filter} onChange={(f) => { setFilter(f); setLimit(PAGE); }} />
      <TextInput
        accessibilityLabel="Search bills by number or party"
        placeholder="Search number or party"
        placeholderTextColor={c.textMuted}
        value={search}
        onChangeText={(t) => { setSearch(t); setLimit(PAGE); }}
        style={{ minHeight: touch, borderWidth: 1, borderColor: c.border, borderRadius: radius.md, paddingHorizontal: space.md, color: c.text, backgroundColor: c.surface, fontSize: font.bodyLarge }}
      />
      <ErrorBox message={error} />
    </View>
  );

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: c.background }}
      data={data ?? []}
      keyExtractor={(d) => d.id}
      ListHeaderComponent={header}
      contentContainerStyle={{ paddingBottom: 140 }}
      onEndReachedThreshold={0.4}
      onEndReached={() => {
        if (data && data.length >= limit) setLimit((l) => l + PAGE);
      }}
      renderItem={({ item: d }) => (
        <View>
          <ListItem
            title={d.party_name}
            subtitle={`${d.number} · ${formatDate(d.doc_date)}${filter !== 'sales' ? ` · ${DOC_TYPE_NAMES[d.doc_type]}` : ''}`}
            right={formatINR(d.grand_total)}
            rightSub={d.status === 'cancelled' ? 'Cancelled' : d.balance_due > 0 ? `Due ${formatINR(d.balance_due)}` : d.payment_status === 'paid' ? 'Paid' : null}
            tone={d.status === 'cancelled' ? 'muted' : undefined}
            onPress={() => router.push(routes.document(d.id))}
          />
        </View>
      )}
      ListEmptyComponent={loading ? undefined : <Empty title="Nothing here yet" message="Bills you create appear here." />}
      ListFooterComponent={data && data.length >= limit ? <T tone="muted" align="center" style={{ padding: space.md }}>Loading more…</T> : undefined}
    />
  );
}
