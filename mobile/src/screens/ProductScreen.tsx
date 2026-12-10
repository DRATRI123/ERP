/** Product form (new / edit) with stock, movement history and actions for existing products. */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { SelectField } from '../components/pickers';
import { Badge, Button, Card, Chips, ErrorBox, Field, KV, ListItem, Loading, Row, Screen, SectionTitle, T, Toggle } from '../components/ui';
import { errorMessage, fieldOf, useEngineQuery } from '../hooks/useEngine';
import type { Product, ProductInput } from '../models/types';
import { routes } from '../navigation/routes';
import { api } from '../services/engine';
import { onNextScan } from '../state/scan';
import { useSession } from '../state/session';
import { space } from '../theme';
import { formatDate, isValidIsoDate } from '../utilities/dates';
import { formatINR, formatQty, formatRate, paiseToInput, parseQty, parseRate, parseRupees } from '../utilities/money';

const MOVEMENT_NAMES: Record<string, string> = {
  opening: 'Opening stock',
  sale: 'Sale',
  purchase: 'Purchase',
  sales_return: 'Sales return',
  purchase_return: 'Purchase return',
  adjustment: 'Adjustment',
  damaged: 'Damaged',
  expired: 'Expired',
  reversal: 'Reversal',
  challan: 'Delivery challan',
};

export function ProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useSession();
  const isNew = id === 'new';
  const existing = useEngineQuery(() => (isNew ? Promise.resolve(null) : api.products.get(s.biz, id)), [id]);
  if (!isNew && !existing.data) return existing.error ? <Screen><ErrorBox message={existing.error} /></Screen> : <Loading />;
  return <ProductForm key={existing.data?.id ?? 'new'} initial={existing.data} />;
}

function ProductForm({ initial }: { initial: Product | null }) {
  const s = useSession();
  const business = s.business!;
  const units = s.constants?.units ?? ['pcs'];
  const rates = s.constants?.default_gst_rates_bp ?? [0, 500, 1200, 1800, 2800];
  const [f, setF] = useState({
    kind: initial?.kind ?? ('goods' as Product['kind']),
    name: initial?.name ?? '',
    sku: initial?.sku ?? '',
    barcode: initial?.barcode ?? '',
    hsn_sac: initial?.hsn_sac ?? '',
    category: initial?.category ?? '',
    brand: initial?.brand ?? '',
    unit: initial?.unit ?? 'pcs',
    selling_price: paiseToInput(initial?.selling_price ?? null),
    purchase_price: paiseToInput(initial?.purchase_price ?? null),
    mrp: paiseToInput(initial?.mrp ?? null),
    discount: initial?.discount_bp ? formatRate(initial.discount_bp).replace('%', '') : '',
    gst_rate_bp: initial?.gst_rate_bp ?? (business.gst_scheme === 'regular' ? 1800 : 0),
    price_includes_tax: initial?.price_includes_tax ?? business.prices_include_tax,
    track_stock: initial?.track_stock ?? true,
    opening_stock: '',
    min_stock: initial ? formatQty(initial.min_stock) : '',
    batch_no: '',
    expiry_date: '',
    description: initial?.description ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [field, setField] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const err = (k: string) => (field === k ? error : null);
  const movements = useEngineQuery(() => (initial ? api.products.movements(s.biz, initial.id, 100) : Promise.resolve([])), [initial?.id]);

  useEffect(() => {
    if (f.kind === 'service') set('track_stock', false);
  }, [f.kind]);

  const save = async () => {
    setError(null);
    setField(undefined);
    const sp = parseRupees(f.selling_price || '0');
    const pp = parseRupees(f.purchase_price || '0');
    const mrp = parseRupees(f.mrp || '0');
    const disc = f.discount.trim() ? parseRate(f.discount) : 0;
    const open = f.opening_stock.trim() ? parseQty(f.opening_stock) : 0;
    const min = f.min_stock.trim() ? parseQty(f.min_stock) : 0;
    if (sp === null) return (setError('Enter a valid selling price'), setField('selling_price'));
    if (pp === null) return (setError('Enter a valid purchase price'), setField('purchase_price'));
    if (mrp === null) return (setError('Enter a valid MRP'), setField('mrp'));
    if (disc === null) return (setError('Discount must be a percentage'), setField('discount_bp'));
    if (open === null || min === null) return setError('Stock quantities must be numbers');
    if (f.expiry_date && !isValidIsoDate(f.expiry_date)) return (setError('Expiry must be YYYY-MM-DD'), setField('expiry_date'));
    const input: ProductInput = {
      kind: f.kind,
      name: f.name.trim(),
      sku: f.sku.trim() || null,
      barcode: f.barcode.trim() || null,
      hsn_sac: f.hsn_sac.trim() || null,
      category: f.category.trim() || null,
      brand: f.brand.trim() || null,
      description: f.description.trim() || null,
      unit: f.unit,
      selling_price: sp,
      purchase_price: pp,
      mrp,
      discount_bp: disc,
      gst_rate_bp: f.gst_rate_bp,
      price_includes_tax: f.price_includes_tax,
      track_stock: f.track_stock,
      min_stock: min,
      ...(initial ? {} : { opening_stock: open, batch_no: f.batch_no.trim() || null, expiry_date: f.expiry_date.trim() || null }),
    };
    setBusy(true);
    try {
      const p = initial ? await api.products.update(s.biz, initial.id, input) : await api.products.create(s.biz, input);
      s.touch();
      if (initial) router.back();
      else router.replace(routes.product(p.id));
    } catch (e) {
      setError(errorMessage(e));
      setField(fieldOf(e));
    } finally {
      setBusy(false);
    }
  };

  const act = async (f2: () => Promise<unknown>, after?: (r: unknown) => void) => {
    try {
      const r = await f2();
      s.touch();
      after?.(r);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const scanBarcode = () => {
    onNextScan((code) => set('barcode', code));
    router.push(routes.scan);
  };

  return (
    <Screen footer={<Button title={initial ? 'Save changes' : 'Add product'} onPress={() => void save()} loading={busy} />}>
      <Stack.Screen options={{ title: initial ? initial.name : 'New product' }} />
      {initial ? (
        <Card style={{ marginBottom: space.lg }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View>
              <T size="small" tone="muted">In stock</T>
              <T size="heading" tone={initial.low_stock ? 'danger' : 'default'}>{initial.track_stock ? `${formatQty(initial.stock)} ${initial.unit}` : '—'}</T>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <T size="small" tone="muted">Average cost</T>
              <T weight="700">{formatINR(initial.avg_cost)}</T>
              {initial.track_stock ? <T size="caption" tone="muted">Value {formatINR(Math.round((initial.avg_cost * initial.stock) / 1000))}</T> : null}
            </View>
          </Row>
          {initial.low_stock ? <Badge label="Low stock" tone="danger" /> : null}
          {initial.archived_at ? <Badge label="Archived" tone="warning" /> : null}
          <Row style={{ marginTop: space.md, flexWrap: 'wrap' }} gap={space.sm}>
            {initial.track_stock ? <Button title="Adjust stock" variant="secondary" onPress={() => router.push(routes.stockAdjust(initial.id))} /> : null}
            <Button title="Duplicate" variant="ghost" onPress={() => void act(() => api.products.duplicate(s.biz, initial.id), (p) => router.replace(routes.product((p as Product).id)))} />
            {initial.archived_at ? (
              <Button title="Restore" variant="ghost" onPress={() => void act(() => api.products.restore(s.biz, initial.id), () => router.back())} />
            ) : (
              <Button title="Archive" variant="ghost" onPress={() => void act(() => api.products.archive(s.biz, initial.id), () => router.back())} />
            )}
          </Row>
        </Card>
      ) : null}
      <ErrorBox message={error && !field ? error : null} />
      <Chips value={f.kind} onChange={(k) => set('kind', k)} options={[{ key: 'goods', label: 'Goods' }, { key: 'service', label: 'Service' }]} />
      <Field label="Name *" value={f.name} onChangeText={(v) => set('name', v)} error={err('name')} />
      <Row>
        <View style={{ flex: 1 }}>
          <Field label="Selling price ₹" value={f.selling_price} onChangeText={(v) => set('selling_price', v)} keyboardType="decimal-pad" error={err('selling_price')} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Purchase price ₹" value={f.purchase_price} onChangeText={(v) => set('purchase_price', v)} keyboardType="decimal-pad" error={err('purchase_price')} />
        </View>
      </Row>
      <Row>
        <View style={{ flex: 1 }}>
          <Field label="MRP ₹" value={f.mrp} onChangeText={(v) => set('mrp', v)} keyboardType="decimal-pad" error={err('mrp')} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Default discount %" value={f.discount} onChangeText={(v) => set('discount', v)} keyboardType="decimal-pad" error={err('discount_bp')} />
        </View>
      </Row>
      {business.gst_scheme === 'regular' ? (
        <>
          <SelectField label="GST rate" value={String(f.gst_rate_bp)} options={rates.map((r) => ({ key: String(r), label: formatRate(r) }))} onChange={(k) => set('gst_rate_bp', Number(k))} searchable={false} error={err('gst_rate_bp')} />
          <Toggle label="Selling price includes GST" value={f.price_includes_tax} onChange={(v) => set('price_includes_tax', v)} />
        </>
      ) : null}
      <Field label={f.kind === 'service' ? 'SAC code' : 'HSN code'} value={f.hsn_sac} onChangeText={(v) => set('hsn_sac', v)} keyboardType="number-pad" error={err('hsn_sac')} />
      <SelectField label="Unit" value={f.unit} options={units.map((u) => ({ key: u, label: u }))} onChange={(k) => set('unit', k)} />
      <Field label="Category" value={f.category} onChangeText={(v) => set('category', v)} />
      <Field label="Brand" value={f.brand} onChangeText={(v) => set('brand', v)} />
      <Row>
        <View style={{ flex: 1 }}>
          <Field label="Barcode" value={f.barcode} onChangeText={(v) => set('barcode', v)} error={err('barcode')} />
        </View>
        <Button title="Scan" variant="secondary" onPress={scanBarcode} style={{ marginTop: 6 }} />
      </Row>
      <Field label="SKU / item code" value={f.sku} onChangeText={(v) => set('sku', v)} error={err('sku')} />
      {f.kind === 'goods' ? (
        <>
          <Toggle label="Track stock" value={f.track_stock} onChange={(v) => set('track_stock', v)} />
          {f.track_stock ? (
            <>
              {!initial ? (
                <>
                  <Field label={`Opening stock (${f.unit})`} value={f.opening_stock} onChangeText={(v) => set('opening_stock', v)} keyboardType="decimal-pad" hint="Valued at the purchase price" error={err('opening_stock')} />
                  <Row>
                    <View style={{ flex: 1 }}>
                      <Field label="Batch" value={f.batch_no} onChangeText={(v) => set('batch_no', v)} placeholder="optional" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Field label="Expiry" value={f.expiry_date} onChangeText={(v) => set('expiry_date', v)} placeholder="YYYY-MM-DD" error={err('expiry_date')} />
                    </View>
                  </Row>
                </>
              ) : (
                <T size="small" tone="muted" style={{ marginBottom: space.md }}>Stock changes only through bills or a stock adjustment, so its history stays complete.</T>
              )}
              <Field label="Low-stock alert at" value={f.min_stock} onChangeText={(v) => set('min_stock', v)} keyboardType="decimal-pad" />
            </>
          ) : null}
        </>
      ) : null}
      <Field label="Description" value={f.description} onChangeText={(v) => set('description', v)} multiline />

      {initial && movements.data?.length ? (
        <>
          <SectionTitle>Stock history</SectionTitle>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {movements.data.map((m) => (
              <ListItem
                key={m.id}
                title={`${MOVEMENT_NAMES[m.kind] ?? m.kind}${m.ref_number ? ` · ${m.ref_number}` : ''}`}
                subtitle={`${formatDate(m.date)}${m.batch_no ? ` · batch ${m.batch_no}` : ''}${m.note ? ` · ${m.note}` : ''}`}
                right={`${m.qty > 0 ? '+' : ''}${formatQty(m.qty)}`}
                rightSub={`bal ${formatQty(m.balance)}`}
                tone={m.qty < 0 ? 'danger' : 'success'}
                onPress={m.ref_type === 'document' && m.ref_id ? () => router.push(routes.document(m.ref_id!)) : undefined}
              />
            ))}
          </Card>
          <KV k="Movements shown" v={String(movements.data.length)} />
        </>
      ) : null}
    </Screen>
  );
}
