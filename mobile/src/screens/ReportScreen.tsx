import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { Button, Card, Chips, Empty, ErrorBox, Field, Loading, Row, Screen, Segmented, T } from '../components/ui';
import { errorMessage, useEngineQuery } from '../hooks/useEngine';
import { reportLabel } from '../navigation/routes';
import { api } from '../services/engine';
import { cellText, columnLabel, isMoneyColumn, shareCsv, sharePdfTable } from '../services/exports';
import { useSession } from '../state/session';
import { space, useTheme } from '../theme';
import { formatDate, isValidIsoDate, RANGE_LABELS, rangeFor, today, type RangeKey } from '../utilities/dates';
import { formatINR } from '../utilities/money';

const GROUPED = new Set(['sales_by_period', 'purchases_by_period']);
const NO_PERIOD = new Set(['low_stock', 'stock_summary', 'receivables', 'payables', 'expiring_batches']);
const MAX_ROWS_ON_SCREEN = 300;
/** Running balances, prices and limits are not summed. */
const NO_SUM = /(^|_)(bal|balance|price|cost|mrp|credit_limit|opening|closing)$/;

export function ReportScreen() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const s = useSession();
  const { c } = useTheme();
  const [range, setRange] = useState<RangeKey>('thisMonth');
  const [custom, setCustom] = useState({ from: today(), to: today() });
  const [group, setGroup] = useState<'day' | 'week' | 'month'>('day');
  const [error, setError] = useState<string | null>(null);
  const period = range === 'custom' ? custom : rangeFor(range);
  const ok = range !== 'custom' || (isValidIsoDate(custom.from) && isValidIsoDate(custom.to) && custom.from <= custom.to);
  const { data, error: loadError, loading } = useEngineQuery(
    () => (ok ? api.report(s.biz, name, { ...period, group: GROUPED.has(name) ? group : undefined, days: name === 'expiring_batches' ? 90 : undefined }) : Promise.resolve(null)),
    [name, period.from, period.to, group, ok],
  );
  const title = reportLabel(name);
  const rows = data?.rows ?? [];
  const cols = rows.length ? Object.keys(rows[0]).filter((k) => !/(^|_)id$/.test(k)) : [];
  const shown = rows.slice(0, MAX_ROWS_ON_SCREEN).map((r) => Object.fromEntries(cols.map((k) => [k, r[k]])));
  const totals = cols.map((k) => (isMoneyColumn(k) && !NO_SUM.test(k) && rows.every((r) => typeof r[k] === 'number' || r[k] === null) ? rows.reduce((a, r) => a + ((r[k] as number) ?? 0), 0) : null));

  const exportAs = async (kind: 'csv' | 'pdf') => {
    if (!s.business) return;
    try {
      const all = rows.map((r) => Object.fromEntries(cols.map((k) => [k, r[k]])));
      const sub = NO_PERIOD.has(name) ? `as on ${formatDate(today())}` : `${formatDate(data!.from)} to ${formatDate(data!.to)}`;
      if (kind === 'csv') await shareCsv(`${title} ${sub}`, all);
      else await sharePdfTable(title, sub, s.business, all);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title }} />
      {!NO_PERIOD.has(name) ? (
        <>
          <Segmented
            value={range}
            onChange={setRange}
            options={[...(Object.keys(RANGE_LABELS) as Exclude<RangeKey, 'custom'>[]).map((k) => ({ key: k as RangeKey, label: RANGE_LABELS[k] })), { key: 'custom' as RangeKey, label: 'Custom' }]}
          />
          {range === 'custom' ? (
            <Row style={{ marginTop: space.sm }}>
              <View style={{ flex: 1 }}>
                <Field label="From" value={custom.from} onChangeText={(v) => setCustom((x) => ({ ...x, from: v }))} />
              </View>
              <View style={{ flex: 1 }}>
                <Field label="To" value={custom.to} onChangeText={(v) => setCustom((x) => ({ ...x, to: v }))} error={ok ? null : 'Check the dates (YYYY-MM-DD)'} />
              </View>
            </Row>
          ) : null}
        </>
      ) : null}
      {GROUPED.has(name) ? (
        <Chips value={group} onChange={setGroup} options={[{ key: 'day', label: 'Daily' }, { key: 'week', label: 'Weekly' }, { key: 'month', label: 'Monthly' }]} />
      ) : null}
      {name === 'profit_estimate' ? (
        <Card style={{ marginVertical: space.md }}>
          <T size="small" tone="muted">
            Management estimate: sales (excluding GST) − cost of goods sold at moving average cost − expenses. It is not an audited
            profit and loss statement.
          </T>
        </Card>
      ) : null}
      {name === 'gst_summary' || name === 'hsn_summary' ? (
        <Card style={{ marginVertical: space.md }}>
          <T size="small" tone="muted">Working figures from your bills. Check against your GST portal data before filing GSTR-1 / GSTR-3B.</T>
        </Card>
      ) : null}
      <ErrorBox message={error ?? loadError} />
      <Row gap={space.sm} style={{ marginVertical: space.md }}>
        <Button title="Share PDF" variant="secondary" style={{ flex: 1 }} onPress={() => void exportAs('pdf')} disabled={!rows.length} />
        <Button title="Share CSV" variant="secondary" style={{ flex: 1 }} onPress={() => void exportAs('csv')} disabled={!rows.length} />
      </Row>
      {loading && !data ? <Loading /> : null}
      {data && rows.length === 0 ? <Empty title="No data for this period" /> : null}
      {rows.length ? (
        <Card style={{ padding: 0 }}>
          <ScrollView horizontal>
            <View>
              <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: c.border }}>
                {cols.map((k) => (
                  <T key={k} size="caption" weight="700" tone="muted" style={{ width: 120, padding: space.sm }}>{columnLabel(k)}</T>
                ))}
              </View>
              {shown.map((r, i) => (
                <View key={i} style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: c.border }}>
                  {cols.map((k) => (
                    <T key={k} size="small" style={{ width: 120, padding: space.sm }} align={typeof r[k] === 'number' ? 'right' : 'left'} numberOfLines={2}>
                      {cellText(k, r[k])}
                    </T>
                  ))}
                </View>
              ))}
              {totals.some((t) => t !== null) ? (
                <View style={{ flexDirection: 'row' }}>
                  {totals.map((t, i) => (
                    <T key={cols[i]} size="small" weight="700" style={{ width: 120, padding: space.sm }} align="right">
                      {i === 0 && t === null ? 'Total' : t !== null ? formatINR(t, { symbol: false }) : ''}
                    </T>
                  ))}
                </View>
              ) : null}
            </View>
          </ScrollView>
        </Card>
      ) : null}
      {rows.length > MAX_ROWS_ON_SCREEN ? <T tone="muted" size="small" style={{ marginTop: space.sm }}>Showing {MAX_ROWS_ON_SCREEN} of {rows.length} rows. Export to see all.</T> : null}
    </Screen>
  );
}
