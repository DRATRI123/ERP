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
import { useT } from '../i18n/context';
import type { UiKey } from '../i18n/ui';
import { routes } from '../navigation/routes';
import { api } from '../services/engine';
import { useSession } from '../state/session';
import { space, useTheme } from '../theme';
import { formatDate, isValidIsoDate, monthLabel, RANGE_LABELS, rangeFor, today, type RangeKey } from '../utilities/dates';
import { formatINR, formatINRShort, formatQty } from '../utilities/money';

const RANGE_KEYS = [...(Object.keys(RANGE_LABELS) as Exclude<RangeKey, 'custom'>[]), 'custom'] as RangeKey[];

export function HomeScreen() {
  const s = useSession();
  const { c } = useTheme();
  const { tr } = useT();
  const rangeOptions = RANGE_KEYS.map((k) => ({ key: k, label: tr(`range.${k}` as UiKey) }));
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
          <T size="small" tone="muted">{s.business?.gstin ? `GSTIN ${s.business.gstin}` : tr('home.notGst')}</T>
          <T size="heading" numberOfLines={1}>{s.business?.name}</T>
        </View>
      </Row>
      <Segmented options={rangeOptions} value={range} onChange={setRange} />
      {range === 'custom' ? (
        <Row style={{ marginTop: space.sm }}>
          <View style={{ flex: 1 }}>
            <Field label={tr('range.from')} value={custom.from} onChangeText={(v) => setCustom((x) => ({ ...x, from: v }))} error={isValidIsoDate(custom.from) ? null : tr('common.invalidDate')} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label={tr('range.to')} value={custom.to} onChangeText={(v) => setCustom((x) => ({ ...x, to: v }))} error={isValidIsoDate(custom.to) && custom.from <= custom.to ? null : tr('common.invalidRange')} />
          </View>
        </Row>
      ) : null}
      <ErrorBox message={error} />
      {d ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.md }}>
            <Stat label={tr('home.revenue')} value={formatINR(d.revenue, { decimals: false })} hint={tr('home.revenueHint', { count: d.invoices, amount: formatINRShort(d.revenue_excl_tax) })} onPress={() => router.push(routes.report('sales_register'))} />
            <Stat label={tr('home.collections')} value={formatINR(d.collections, { decimals: false })} tone="success" hint={tr('home.collectionsHint')} onPress={() => router.push(routes.report('daily_collection'))} />
            <Stat label={tr('common.expenses')} value={formatINR(d.expenses, { decimals: false })} onPress={() => router.push(routes.expenses)} />
            <Stat label={tr('home.profit')} value={formatINR(d.profit_estimate, { decimals: false })} tone={d.profit_estimate < 0 ? 'danger' : 'default'} hint={tr('home.profitHint')} onPress={() => router.push(routes.report('profit_estimate'))} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: space.md }}>
            <Stat label={tr('home.receivables')} value={formatINR(d.receivables, { decimals: false })} tone="warning" hint={d.overdue ? tr('home.overdue', { amount: formatINRShort(d.overdue) }) : tr('home.nothingOverdue')} onPress={() => router.push(routes.report('receivables'))} />
            <Stat label={tr('home.payables')} value={formatINR(d.payables, { decimals: false })} onPress={() => router.push(routes.report('payables'))} />
          </View>

          <SectionTitle>{tr('home.last6')}</SectionTitle>
          <Card>
            <BarChart data={d.monthly.map((m) => ({ label: monthLabel(m.month), a: m.revenue, b: m.purchases + m.expenses }))} format={formatINRShort} />
            <Legend items={[{ color: c.chartA, label: tr('home.sales') }, { color: c.chartB, label: tr('home.purchasesExpenses') }]} />
          </Card>

          <SectionTitle action={tr('home.allBills')} onAction={() => router.push(routes.billing)}>{tr('home.recentInvoices')}</SectionTitle>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {d.recent_invoices.length === 0 ? (
              <Empty title={tr('home.noInvoices')} message={tr('home.noInvoicesHint')} />
            ) : (
              d.recent_invoices.map((i) => (
                <ListItem
                  key={i.id}
                  title={i.party_name}
                  subtitle={`${i.number} · ${formatDate(i.doc_date)}`}
                  right={formatINR(i.grand_total)}
                  rightSub={i.status === 'cancelled' ? tr('status.cancelled') : i.balance_due > 0 ? tr('money.dueAmount', { amount: formatINR(i.balance_due) }) : tr('status.paid')}
                  tone={i.status === 'cancelled' ? 'muted' : undefined}
                  onPress={() => router.push(routes.document(i.id))}
                />
              ))
            )}
          </Card>

          {d.low_stock.length ? (
            <>
              <SectionTitle action={tr('common.seeAll')} onAction={() => router.push(routes.report('low_stock'))}>{tr('home.lowStock')}</SectionTitle>
              <Card style={{ padding: 0, overflow: 'hidden' }}>
                {d.low_stock.map((p) => (
                  <ListItem
                    key={p.id}
                    title={p.name}
                    right={`${formatQty(p.stock_milli)} ${p.unit}`}
                    rightSub={tr('home.min', { qty: formatQty(p.min_stock_milli) })}
                    tone="danger"
                    onPress={() => router.push(routes.product(p.id))}
                  />
                ))}
              </Card>
            </>
          ) : null}

          {d.recent_payments.length ? (
            <>
              <SectionTitle action={tr('home.allPayments')} onAction={() => router.push(routes.payments)}>{tr('home.recentPayments')}</SectionTitle>
              <Card style={{ padding: 0, overflow: 'hidden' }}>
                {d.recent_payments.map((p) => (
                  <ListItem
                    key={p.id}
                    title={p.party_name || (p.direction === 'in' ? tr('home.received') : tr('money.paid'))}
                    subtitle={`${formatDate(p.payment_date)} · ${p.mode.toUpperCase()}`}
                    right={`${p.direction === 'in' ? '+' : '−'}${formatINR(p.amount)}`}
                    tone={p.direction === 'in' ? 'success' : 'danger'}
                  />
                ))}
              </Card>
            </>
          ) : null}
          <Row style={{ marginTop: space.lg }}>
            <Badge label={tr('home.productsCount', { count: d.counts.products })} />
            <Badge label={tr('home.customersCount', { count: d.counts.customers })} />
            <Badge label={tr('home.suppliersCount', { count: d.counts.suppliers })} />
          </Row>
        </>
      ) : null}
    </Screen>
  );
}
