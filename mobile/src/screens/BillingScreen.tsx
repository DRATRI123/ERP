import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, TextInput, View } from 'react-native';

import { Badge, Button, Empty, ErrorBox, ListItem, Row, Segmented, T } from '../components/ui';
import { useEngineQuery } from '../hooks/useEngine';
import { useT } from '../i18n/context';
import type { UiKey, Vars } from '../i18n/ui';
import type { BillDocument, DocType } from '../models/types';
import { routes } from '../navigation/routes';
import { api } from '../services/engine';
import { useSession } from '../state/session';
import { font, radius, space, touch, useTheme } from '../theme';
import { formatDate } from '../utilities/dates';
import { formatINR } from '../utilities/money';

type Filter = 'sales' | 'returns' | 'quotes' | 'challans' | 'purchases' | 'orders';
const FILTERS: { key: Filter; types: DocType[] }[] = [
  { key: 'sales', types: ['sales_invoice'] },
  { key: 'quotes', types: ['estimate', 'quotation', 'proforma'] },
  { key: 'challans', types: ['delivery_challan'] },
  { key: 'returns', types: ['credit_note', 'debit_note'] },
  { key: 'purchases', types: ['purchase_invoice'] },
  { key: 'orders', types: ['purchase_order'] },
];
const PAGE = 50;

export function statusBadge(d: Pick<BillDocument, 'status' | 'payment_status'>, tr: (k: UiKey, v?: Vars) => string) {
  if (d.status === 'cancelled') return <Badge label={tr('status.cancelled')} tone="danger" />;
  if (d.payment_status === 'paid') return <Badge label={tr('status.paid')} tone="success" />;
  if (d.payment_status === 'partial') return <Badge label={tr('status.partial')} tone="warning" />;
  if (d.payment_status === 'unpaid') return <Badge label={tr('status.unpaid')} tone="danger" />;
  return null;
}

export function BillingScreen() {
  const s = useSession();
  const { c } = useTheme();
  const { tr, docName } = useT();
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
        <Button title={tr('billing.newSale')} onPress={() => router.push(routes.newBill('sales_invoice'))} style={{ flexGrow: 1 }} />
        <Button title={tr('billing.purchase')} variant="secondary" onPress={() => router.push(routes.newBill('purchase_invoice'))} style={{ flexGrow: 1 }} />
      </Row>
      <Row style={{ flexWrap: 'wrap' }} gap={space.sm}>
        <Button title={tr('billing.paymentIn')} variant="secondary" onPress={() => router.push(routes.payment({ direction: 'in' }))} style={{ flexGrow: 1 }} />
        <Button title={tr('billing.paymentOut')} variant="secondary" onPress={() => router.push(routes.payment({ direction: 'out' }))} style={{ flexGrow: 1 }} />
        <Button title={tr('billing.expense')} variant="secondary" onPress={() => router.push(routes.expenses)} style={{ flexGrow: 1 }} />
      </Row>
      <Row style={{ flexWrap: 'wrap' }} gap={space.sm}>
        <Button title={tr('common.customers')} variant="ghost" onPress={() => router.push(routes.parties('customer'))} />
        <Button title={tr('common.suppliers')} variant="ghost" onPress={() => router.push(routes.parties('supplier'))} />
        <Button title={tr('common.payments')} variant="ghost" onPress={() => router.push(routes.payments)} />
        <Button title={tr('billing.estimate')} variant="ghost" onPress={() => router.push(routes.newBill('estimate'))} />
        <Button title={tr('billing.challan')} variant="ghost" onPress={() => router.push(routes.newBill('delivery_challan'))} />
        <Button title={tr('billing.purchaseOrder')} variant="ghost" onPress={() => router.push(routes.newBill('purchase_order'))} />
      </Row>
      <Segmented options={FILTERS.map((f) => ({ key: f.key, label: tr(`billing.filter.${f.key}` as UiKey) }))} value={filter} onChange={(f) => { setFilter(f); setLimit(PAGE); }} />
      <TextInput
        accessibilityLabel={tr('billing.search')}
        placeholder={tr('billing.search')}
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
            subtitle={`${d.number} · ${formatDate(d.doc_date)}${filter !== 'sales' ? ` · ${docName(d.doc_type)}` : ''}`}
            right={formatINR(d.grand_total)}
            rightSub={d.status === 'cancelled' ? tr('status.cancelled') : d.balance_due > 0 ? tr('money.dueAmount', { amount: formatINR(d.balance_due) }) : d.payment_status === 'paid' ? tr('status.paid') : null}
            tone={d.status === 'cancelled' ? 'muted' : undefined}
            onPress={() => router.push(routes.document(d.id))}
          />
        </View>
      )}
      ListEmptyComponent={loading ? undefined : <Empty title={tr('billing.empty')} message={tr('billing.emptyHint')} />}
      ListFooterComponent={data && data.length >= limit ? <T tone="muted" align="center" style={{ padding: space.md }}>{tr('common.loadingMore')}</T> : undefined}
    />
  );
}
