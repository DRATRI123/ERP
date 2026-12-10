/**
 * Dashboard. Keeps three figures apart that are easy to confuse: revenue (what was billed),
 * collections (money actually received) and the profit estimate (revenue − cost of goods −
 * expenses, a management figure, not an audited P&L).
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { BarChart, Legend } from '../components/pickers';
import { Badge, Card, Empty, ErrorBox, Field, ListItem, Row, Screen, SectionTitle, Segmented, Stat, T } from '../components/ui';
import { useEngineQuery } from '../hooks/useEngine';
import { routes } from '../navigation/routes';
import { api } from '../services/engine';
import { useSession } from '../state/session';
import { space, useTheme } from '../theme';
import { formatDate, isValidIsoDate, monthLabel, RANGE_LABELS, rangeFor, today, type RangeKey } from '../utilities/dates';
import { formatINR, formatINRShort, formatQty } from '../utilities/money';

const RANGE_OPTIONS = [...(Object.keys(RANGE_LABELS) as Exclude<RangeKey, 'custom'>[]).map((k) => ({ key: k as RangeKey, label: RANGE_LABELS[k] })), { key: 'custom' as RangeKey, label: 'Custom' }];

export function HomeScreen() {
  const s = useSession();
  const { c } = useTheme();
  const [range, setRange] = useState<RangeKey>('today');
  const [custom, setCustom] = useState({ from: today(), to: today() });
  const period = range === 'custom' ? custom : rangeFor(range);
  const customOk = range !== 'custom' || (isValidIsoDate(custom.from) && isValidIsoDate(custom.to) && custom.from <= custom.to);
  const { data: d, error } = useEngineQuery(
    () => (customOk ? api.dashboard(s.biz, period.from, period.to) : Promise.resolve(null)),
    [s.business?.id, period.from, period.to, customOk],
  );

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between', marginBottom: space.sm }}>
        <View style={{ flex: 1 }}>
          <T size="small" tone="muted">{s.business?.gstin ? `GSTIN ${s.business.gstin}` : 'Not GST registered'}</T>
          <T size="heading" numberOfLines={1}>{s.business?.name}</T>
        </View>
      </Row>
      <Segmented options={RANGE_OPTIONS} value={range} onChange={setRange} />
      {range === 'custom' ? (
        <Row style={{ marginTop: space.sm }}>
          <View style={{ flex: 1 }}>
            <Field label="From (YYYY-MM-DD)" value={custom.from} onChangeText={(v) => setCustom((x) => ({ ...x, from: v }))} error={isValidIsoDate(custom.from) ? null : 'Invalid date'} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="To" value={custom.to} onChangeText={(v) => setCustom((x) => ({ ...x, to: v }))} error={isValidIsoDate(custom.to) && custom.from <= custom.to ? null : 'Invalid range'} />
          </View>
        </Row>
      ) : null}
      <ErrorBox message={error} />
      {d ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.md }}>
            <Stat label="Revenue (billed)" value={formatINR(d.revenue, { decimals: false })} hint={`${d.invoices} invoices · excl. GST ${formatINRShort(d.revenue_excl_tax)}`} onPress={() => router.push(routes.report('sales_register'))} />
            <Stat label="Collections (received)" value={formatINR(d.collections, { decimals: false })} tone="success" hint="Payments recorded" onPress={() => router.push(routes.report('daily_collection'))} />
            <Stat label="Expenses" value={formatINR(d.expenses, { decimals: false })} onPress={() => router.push(routes.expenses)} />
            <Stat label="Profit estimate" value={formatINR(d.profit_estimate, { decimals: false })} tone={d.profit_estimate < 0 ? 'danger' : 'default'} hint="Sales − cost of goods − expenses" onPress={() => router.push(routes.report('profit_estimate'))} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.md }}>
            <Stat label="Customers owe you" value={formatINR(d.receivables, { decimals: false })} tone="warning" hint={d.overdue ? `${formatINRShort(d.overdue)} overdue` : 'Nothing overdue'} onPress={() => router.push(routes.report('receivables'))} />
            <Stat label="You owe suppliers" value={formatINR(d.payables, { decimals: false })} onPress={() => router.push(routes.report('payables'))} />
          </View>

          <SectionTitle>Last 6 months</SectionTitle>
          <Card>
            <BarChart data={d.monthly.map((m) => ({ label: monthLabel(m.month), a: m.revenue, b: m.purchases + m.expenses }))} format={formatINRShort} />
            <Legend items={[{ color: c.chartA, label: 'Sales' }, { color: c.chartB, label: 'Purchases + expenses' }]} />
          </Card>

          <SectionTitle action="All bills" onAction={() => router.push(routes.billing)}>Recent invoices</SectionTitle>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {d.recent_invoices.length === 0 ? (
              <Empty title="No invoices yet" message="Tap Create bill to make your first invoice." />
            ) : (
              d.recent_invoices.map((i) => (
                <ListItem
                  key={i.id}
                  title={i.party_name}
                  subtitle={`${i.number} · ${formatDate(i.doc_date)}`}
                  right={formatINR(i.grand_total)}
                  rightSub={i.status === 'cancelled' ? 'Cancelled' : i.balance_due > 0 ? `Due ${formatINR(i.balance_due)}` : 'Paid'}
                  tone={i.status === 'cancelled' ? 'muted' : undefined}
                  onPress={() => router.push(routes.document(i.id))}
                />
              ))
            )}
          </Card>

          {d.low_stock.length ? (
            <>
              <SectionTitle action="See all" onAction={() => router.push(routes.report('low_stock'))}>Low stock</SectionTitle>
              <Card style={{ padding: 0, overflow: 'hidden' }}>
                {d.low_stock.map((p) => (
                  <ListItem
                    key={p.id}
                    title={p.name}
                    right={`${formatQty(p.stock_milli)} ${p.unit}`}
                    rightSub={`min ${formatQty(p.min_stock_milli)}`}
                    tone="danger"
                    onPress={() => router.push(routes.product(p.id))}
                  />
                ))}
              </Card>
            </>
          ) : null}

          {d.recent_payments.length ? (
            <>
              <SectionTitle action="All payments" onAction={() => router.push(routes.payments)}>Recent payments</SectionTitle>
              <Card style={{ padding: 0, overflow: 'hidden' }}>
                {d.recent_payments.map((p) => (
                  <ListItem
                    key={p.id}
                    title={p.party_name || (p.direction === 'in' ? 'Received' : 'Paid')}
                    subtitle={`${formatDate(p.payment_date)} · ${p.mode.toUpperCase()}`}
                    right={`${p.direction === 'in' ? '+' : '−'}${formatINR(p.amount)}`}
                    tone={p.direction === 'in' ? 'success' : 'danger'}
                  />
                ))}
              </Card>
            </>
          ) : null}
          <Row style={{ marginTop: space.lg }}>
            <Badge label={`${d.counts.products} products`} />
            <Badge label={`${d.counts.customers} customers`} />
            <Badge label={`${d.counts.suppliers} suppliers`} />
          </Row>
        </>
      ) : null}
    </Screen>
  );
}
