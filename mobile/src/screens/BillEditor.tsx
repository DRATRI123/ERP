/**
 * Create, convert or revise any billing document. Totals shown here come from the engine's
 * preview — the screen never computes tax or totals itself — and the same engine code
 * computes them again when the document is saved.
 */
import * as Crypto from 'expo-crypto';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { PickerModal, SelectField } from '../components/pickers';
import { Badge, Button, Card, Chips, ErrorBox, Field, KV, Loading, Row, Screen, SectionTitle, T, Toggle } from '../components/ui';
import { errorMessage, fieldOf } from '../hooks/useEngine';
import { useT } from '../i18n/context';
import type { UiKey } from '../i18n/ui';
import type { DocType, DocumentInput, DocumentPreview, LineIn, Party, PaymentMode, Product } from '../models/types';
import { routes } from '../navigation/routes';
import { api, EngineError } from '../services/engine';
import { onNextScan } from '../state/scan';
import { useSession } from '../state/session';
import { radius, space, useTheme } from '../theme';
import { addDays, isValidIsoDate, today } from '../utilities/dates';
import { formatINR, formatQty, formatRate, paiseToInput, parseQty, parseRate, parseRupees } from '../utilities/money';

interface EditorLine {
  key: string;
  product_id: string | null;
  description: string;
  hsn_sac: string | null;
  unit: string;
  qty: string;
  price: string;
  discount: string; // percent text
  gst_rate_bp: number;
  cess_rate_bp: number;
  inclusive: boolean | null;
  batch_no: string;
  expiry_date: string;
  stock: number | null;
  track_stock: boolean;
}

interface PartyChoice {
  id: string | null;
  name: string;
  phone: string;
  detail?: string;
}

interface Split {
  key: string;
  mode: PaymentMode;
  amount: string;
  reference: string;
}

let lineSeq = 0;
const newKey = () => `l${++lineSeq}`;

function lineFromProduct(p: Product, purchase: boolean): EditorLine {
  return {
    key: newKey(),
    product_id: p.id,
    description: p.name,
    hsn_sac: p.hsn_sac,
    unit: p.unit,
    qty: '1',
    price: paiseToInput(purchase ? p.purchase_price : p.selling_price),
    discount: !purchase && p.discount_bp ? formatRate(p.discount_bp).replace('%', '') : '',
    gst_rate_bp: p.gst_rate_bp,
    cess_rate_bp: p.cess_rate_bp,
    inclusive: purchase ? null : p.price_includes_tax,
    batch_no: '',
    expiry_date: '',
    stock: p.track_stock ? p.stock : null,
    track_stock: p.track_stock,
  };
}

function lineFromInput(l: LineIn): EditorLine {
  return {
    key: newKey(),
    product_id: l.product_id ?? null,
    description: l.description ?? '',
    hsn_sac: l.hsn_sac ?? null,
    unit: l.unit ?? 'pcs',
    qty: formatQty(l.qty),
    price: paiseToInput(l.unit_price ?? 0),
    discount: l.discount_bp ? formatRate(l.discount_bp).replace('%', '') : '',
    gst_rate_bp: l.gst_rate_bp ?? 0,
    cess_rate_bp: l.cess_rate_bp ?? 0,
    inclusive: l.price_includes_tax ?? null,
    batch_no: l.batch_no ?? '',
    expiry_date: l.expiry_date ?? '',
    stock: null,
    track_stock: false,
  };
}

/** Lines that can be sent to the engine; `index` maps preview lines back to editor lines. */
function buildLines(lines: EditorLine[], tr: (k: UiKey) => string): { lines: LineIn[]; index: number[]; problems: Record<string, string> } {
  const out: LineIn[] = [];
  const index: number[] = [];
  const problems: Record<string, string> = {};
  lines.forEach((l, i) => {
    const qty = parseQty(l.qty);
    const price = parseRupees(l.price);
    const disc = l.discount.trim() ? parseRate(l.discount) : 0;
    if (!l.description.trim()) problems[l.key] = tr('bill.err.itemName');
    else if (qty === null || qty <= 0) problems[l.key] = tr('bill.err.qty');
    else if (price === null || price < 0) problems[l.key] = tr('bill.err.price');
    else if (disc === null) problems[l.key] = tr('bill.err.discount');
    else if (l.expiry_date && !isValidIsoDate(l.expiry_date)) problems[l.key] = 'Expiry must be YYYY-MM-DD';
    if (problems[l.key]) return;
    out.push({
      product_id: l.product_id,
      description: l.description.trim(),
      hsn_sac: l.hsn_sac,
      unit: l.unit,
      qty: qty!,
      unit_price: price!,
      discount_bp: disc!,
      gst_rate_bp: l.gst_rate_bp,
      cess_rate_bp: l.cess_rate_bp,
      price_includes_tax: l.inclusive,
      batch_no: l.batch_no.trim() || null,
      expiry_date: l.expiry_date.trim() || null,
    });
    index.push(i);
  });
  return { lines: out, index, problems };
}

export function BillEditor() {
  const params = useLocalSearchParams<{ type?: string; from?: string; edit?: string; party?: string }>();
  const s = useSession();
  const { c } = useTheme();
  const { tr, docName, lang } = useT();
  const business = s.business!;
  const specs = s.constants?.doc_types ?? [];
  const [docType, setDocType] = useState<DocType>((params.type as DocType) || 'sales_invoice');
  const spec = specs.find((d) => d.code === docType);
  const purchaseSide = spec?.side === 'purchase';
  const isReturn = docType === 'credit_note' || docType === 'debit_note';

  const [ready, setReady] = useState(!params.from && !params.edit && !params.party);
  const [date, setDate] = useState(today());
  const [dueDate, setDueDate] = useState('');
  const [party, setParty] = useState<PartyChoice | null>(null);
  const [walkIn, setWalkIn] = useState({ name: '', phone: '' });
  const [inclusive, setInclusive] = useState(business.prices_include_tax);
  const [lines, setLines] = useState<EditorLine[]>([]);
  const [charges, setCharges] = useState<{ key: string; label: string; amount: string; rate: number }[]>([]);
  const [splits, setSplits] = useState<Split[]>([]);
  const [notes, setNotes] = useState('');
  const [supplierNo, setSupplierNo] = useState('');
  const [referenceId, setReferenceId] = useState<string | null>(null);
  const [preview, setPreview] = useState<DocumentPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [partyPicker, setPartyPicker] = useState(false);
  const [productPicker, setProductPicker] = useState(false);
  const clientRef = useRef<string>(Crypto.randomUUID());

  // Load the source document when converting or revising, or a preselected party.
  useEffect(() => {
    void (async () => {
      try {
        if (params.edit) {
          const d = await api.documents.get(s.biz, params.edit);
          setDocType(d.doc_type);
          setDate(d.doc_date);
          setDueDate(d.due_date ?? '');
          setInclusive(d.prices_include_tax);
          setParty(d.party_id ? { id: d.party_id, name: d.party_name, phone: d.party_phone ?? '' } : null);
          if (!d.party_id) setWalkIn({ name: d.party_name, phone: d.party_phone ?? '' });
          setLines(
            d.lines.filter((l) => !l.is_charge).map((l) => lineFromInput({ ...l, unit_price: l.unit_price, price_includes_tax: null })),
          );
          setCharges(d.lines.filter((l) => l.is_charge).map((l) => ({ key: newKey(), label: l.description, amount: paiseToInput(l.unit_price), rate: l.gst_rate_bp })));
          setNotes(d.notes ?? '');
          setSupplierNo(d.supplier_invoice_no ?? '');
          setReferenceId(d.reference_id);
        } else if (params.from) {
          const input = await api.documents.convert(s.biz, params.from, docType);
          if (input.prices_include_tax !== null && input.prices_include_tax !== undefined) setInclusive(input.prices_include_tax);
          if (input.party_id) {
            const p = await api.parties.get(s.biz, input.party_id);
            setParty({ id: p.id, name: p.name, phone: p.phone ?? '' });
          } else {
            setWalkIn({ name: input.party_name ?? '', phone: input.party_phone ?? '' });
          }
          setLines(input.lines.map(lineFromInput));
          setReferenceId(input.reference_id ?? params.from);
          setNotes(input.notes ?? '');
        } else if (params.party) {
          const p = await api.parties.get(s.biz, params.party);
          setParty({ id: p.id, name: p.name, phone: p.phone ?? '' });
        }
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setReady(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!params.edit && business.payment_terms_days > 0 && docType === 'sales_invoice') setDueDate(addDays(date, business.payment_terms_days));
  }, [date, docType, business.payment_terms_days, params.edit]);

  const built = useMemo(() => buildLines(lines, tr), [lines, tr]);

  const input = useMemo((): DocumentInput => {
    const ch = charges
      .map((x) => ({ label: x.label.trim(), amount: parseRupees(x.amount) ?? 0, gst_rate_bp: x.rate }))
      .filter((x) => x.label && x.amount > 0);
    const pays = splits
      .map((p) => ({ mode: p.mode, amount: parseRupees(p.amount) ?? 0, reference: p.reference.trim() || null }))
      .filter((p) => p.amount > 0);
    return {
      doc_type: docType,
      doc_date: date,
      due_date: dueDate && isValidIsoDate(dueDate) ? dueDate : null,
      client_ref: params.edit ? null : clientRef.current,
      party_id: party?.id ?? null,
      party_name: party ? null : walkIn.name.trim() || null,
      party_phone: party ? null : walkIn.phone.trim() || null,
      prices_include_tax: inclusive,
      lines: built.lines,
      charges: ch,
      payments: spec?.payment_direction && !params.edit ? pays : [],
      notes: notes.trim() || null,
      reference_id: referenceId,
      supplier_invoice_no: purchaseSide ? supplierNo.trim() || null : null,
    };
  }, [docType, date, dueDate, party, walkIn, inclusive, built, charges, splits, notes, referenceId, supplierNo, purchaseSide, spec, params.edit]);

  // Live totals from the engine, debounced.
  useEffect(() => {
    if (!ready) return;
    if (input.lines.length === 0) {
      setPreview(null);
      return;
    }
    const t = setTimeout(() => {
      api.documents
        .preview(s.biz, input)
        .then((p) => {
          setPreview(p);
          setPreviewError(null);
        })
        .catch((e) => setPreviewError(errorMessage(e)));
    }, 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, ready]);

  const addProduct = useCallback(
    (p: Product) => {
      setLines((ls) => {
        const i = ls.findIndex((l) => l.product_id === p.id);
        if (i >= 0) {
          const q = (parseQty(ls[i].qty) ?? 0) + 1000;
          return ls.map((l, j) => (j === i ? { ...l, qty: formatQty(q) } : l));
        }
        return [...ls, lineFromProduct(p, purchaseSide)];
      });
    },
    [purchaseSide],
  );

  const scan = () => {
    onNextScan(async (code) => {
      try {
        const p = await api.products.findByCode(s.biz, code);
        if (p) addProduct(p);
        else Alert.alert(tr('products.notFound'), tr('products.notFoundCode', { code }), [{ text: tr('common.ok') }, { text: tr('products.add'), onPress: () => router.push(routes.product('new')) }]);
      } catch (e) {
        Alert.alert(tr('common.scanFailed'), errorMessage(e));
      }
    });
    router.push(routes.scan);
  };

  const update = (key: string, patch: Partial<EditorLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const remove = (key: string) => setLines((ls) => ls.filter((l) => l.key !== key));
  const step = (l: EditorLine, delta: number) => {
    const q = Math.max(0, (parseQty(l.qty) ?? 0) + delta * 1000);
    update(l.key, { qty: formatQty(q) });
  };

  const save = async (overrideCredit = false) => {
    setError(null);
    setErrorField(undefined);
    if (Object.keys(built.problems).length) return setError(tr('bill.err.incomplete'));
    if (built.lines.length === 0) return setError(tr('bill.err.noItems'));
    if (!isValidIsoDate(date)) return setError(tr('bill.err.date'));
    if (spec?.party_required && !party) return setError(tr(purchaseSide ? 'bill.err.chooseSupplier' : 'bill.err.chooseCustomer'));
    setSaving(true);
    try {
      const doc = params.edit
        ? await api.documents.update(s.biz, params.edit, { ...input, override_credit_limit: overrideCredit })
        : await api.documents.create(s.biz, { ...input, override_credit_limit: overrideCredit });
      s.touch();
      router.replace(routes.document(doc.id));
    } catch (e) {
      if (e instanceof EngineError && e.field === 'credit_limit') {
        Alert.alert(tr('bill.creditLimit'), e.message, [
          { text: tr('common.cancel'), style: 'cancel' },
          { text: tr('bill.saveAnyway'), style: 'destructive', onPress: () => void save(true) },
        ]);
      } else {
        setError(errorMessage(e));
        setErrorField(fieldOf(e));
      }
    } finally {
      setSaving(false);
    }
  };

  if (!ready) return <Loading />;
  const t = preview?.totals;
  const rates = s.constants?.default_gst_rates_bp ?? [0, 500, 1200, 1800, 2800];
  const modes = s.constants?.payment_modes ?? ['cash', 'upi', 'bank', 'card', 'cheque'];
  const paidNow = input.payments?.reduce((a, p) => a + p.amount, 0) ?? 0;
  const typeName = lang === 'en' ? docName(docType).toLowerCase() : docName(docType);
  const title = tr(params.edit ? 'bill.edit' : 'bill.new', { type: typeName });

  return (
    <Screen
      footer={
        <Row style={{ justifyContent: 'space-between' }}>
          <View>
            <T size="small" tone="muted">{preview?.title ?? spec?.title ?? ''}</T>
            <T size="title">{t ? formatINR(t.grand_total) : '₹0.00'}</T>
          </View>
          <Button title={tr(params.edit ? 'bill.saveRevision' : 'bill.save')} onPress={() => void save()} loading={saving} disabled={built.lines.length === 0} style={{ minWidth: 140 }} />
        </Row>
      }
    >
      <Stack.Screen options={{ title }} />
      <ErrorBox message={error} />
      {params.edit ? (
        <Card style={{ marginBottom: space.md }}>
          <T size="small" tone="muted">{tr('bill.revisionNote')}</T>
        </Card>
      ) : null}
      {!params.edit && !params.from ? (
        <Chips
          value={docType}
          onChange={(k) => setDocType(k)}
          options={(purchaseSide ? (['purchase_invoice', 'purchase_order', 'debit_note'] as DocType[]) : (['sales_invoice', 'estimate', 'quotation', 'proforma', 'delivery_challan', 'credit_note'] as DocType[])).map((k) => ({ key: k, label: docName(k) }))}
        />
      ) : null}

      <Row>
        <View style={{ flex: 1 }}>
          <Field label={tr('common.date')} value={date} onChangeText={setDate} error={isValidIsoDate(date) ? (errorField === 'doc_date' ? error : null) : 'YYYY-MM-DD'} />
        </View>
        {docType === 'sales_invoice' || docType === 'purchase_invoice' ? (
          <View style={{ flex: 1 }}>
            <Field label={tr('bill.dueDate')} value={dueDate} onChangeText={setDueDate} placeholder={tr('common.optional')} error={!dueDate || isValidIsoDate(dueDate) ? null : 'YYYY-MM-DD'} />
          </View>
        ) : null}
      </Row>

      <SectionTitle>{tr(purchaseSide ? 'common.supplier' : 'common.customer')}</SectionTitle>
      {party ? (
        <Card onPress={() => setPartyPicker(true)}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <T weight="700">{party.name}</T>
              {party.detail || party.phone ? <T size="small" tone="muted">{party.detail ?? party.phone}</T> : null}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={tr('common.change')} onPress={() => setParty(null)} hitSlop={12}>
              <T tone="primary" weight="600">{tr('common.change')}</T>
            </Pressable>
          </Row>
        </Card>
      ) : (
        <View>
          <Button title={tr(purchaseSide ? 'bill.chooseSupplier' : 'bill.chooseCustomer')} variant="secondary" onPress={() => setPartyPicker(true)} />
          {!spec?.party_required ? (
            <View style={{ marginTop: space.md }}>
              <T size="small" tone="muted" style={{ marginBottom: space.sm }}>{tr('bill.walkIn')}</T>
              <Row>
                <View style={{ flex: 1 }}>
                  <Field label={tr('common.name')} value={walkIn.name} onChangeText={(v) => setWalkIn((w) => ({ ...w, name: v }))} placeholder={tr('bill.walkInPlaceholder')} />
                </View>
                <View style={{ flex: 1 }}>
                  <Field label={tr('common.phone')} value={walkIn.phone} onChangeText={(v) => setWalkIn((w) => ({ ...w, phone: v }))} keyboardType="phone-pad" />
                </View>
              </Row>
            </View>
          ) : null}
        </View>
      )}
      {purchaseSide && docType === 'purchase_invoice' ? (
        <Field label={tr('bill.supplierBillNo')} value={supplierNo} onChangeText={setSupplierNo} />
      ) : null}

      <SectionTitle>{tr('common.items')}</SectionTitle>
      <Row gap={space.sm}>
        <Button title={tr('bill.addItem')} onPress={() => setProductPicker(true)} style={{ flex: 1 }} />
        <Button title={tr('common.scan')} variant="secondary" onPress={scan} />
        <Button
          title={tr('bill.custom')}
          variant="ghost"
          onPress={() =>
            setLines((ls) => [
              ...ls,
              { key: newKey(), product_id: null, description: '', hsn_sac: null, unit: 'pcs', qty: '1', price: '', discount: '', gst_rate_bp: business.gst_scheme === 'regular' ? 1800 : 0, cess_rate_bp: 0, inclusive: null, batch_no: '', expiry_date: '', stock: null, track_stock: false },
            ])
          }
        />
      </Row>
      {lines.map((l, i) => {
        const pi = built.index.indexOf(i);
        const lt = pi >= 0 ? t?.lines[pi] : undefined;
        const qty = parseQty(l.qty) ?? 0;
        const short = !purchaseSide && !isReturn && spec?.stock === -1 && l.track_stock && l.stock !== null && qty > l.stock;
        return (
          <Card key={l.key} style={{ marginTop: space.md, borderColor: built.problems[l.key] ? c.danger : c.border }}>
            <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                {l.product_id ? (
                  <T weight="700">{l.description}</T>
                ) : (
                  <Field label={tr('bill.itemName')} value={l.description} onChangeText={(v) => update(l.key, { description: v })} />
                )}
                <T size="small" tone="muted">
                  {[l.hsn_sac ? `HSN ${l.hsn_sac}` : null, l.stock !== null ? tr('bill.inStock', { qty: `${formatQty(l.stock)} ${l.unit}` }) : null].filter(Boolean).join(' · ')}
                </T>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${l.description || 'item'}`} onPress={() => remove(l.key)} hitSlop={12}>
                <T tone="danger" weight="600">{tr('common.remove')}</T>
              </Pressable>
            </Row>
            <Row style={{ marginTop: space.sm }} gap={space.sm}>
              <Button title="−" variant="secondary" onPress={() => step(l, -1)} style={{ width: 48, paddingHorizontal: 0 }} accessibilityHint="Decrease quantity" />
              <View style={{ flex: 1 }}>
                <Field label={tr('bill.qty', { unit: l.unit })} value={l.qty} onChangeText={(v) => update(l.key, { qty: v })} keyboardType="decimal-pad" />
              </View>
              <Button title="+" variant="secondary" onPress={() => step(l, 1)} style={{ width: 48, paddingHorizontal: 0 }} accessibilityHint="Increase quantity" />
            </Row>
            <Row gap={space.sm}>
              <View style={{ flex: 1.3 }}>
                <Field label={tr((l.inclusive ?? inclusive) ? 'bill.rateIncl' : 'bill.rateExcl')} value={l.price} onChangeText={(v) => update(l.key, { price: v })} keyboardType="decimal-pad" />
              </View>
              <View style={{ flex: 1 }}>
                <Field label={tr('bill.discountPct')} value={l.discount} onChangeText={(v) => update(l.key, { discount: v })} keyboardType="decimal-pad" placeholder="0" />
              </View>
            </Row>
            {business.gst_scheme === 'regular' ? (
              <SelectField
                label={tr('bill.gstRate')}
                value={String(l.gst_rate_bp)}
                options={rates.map((r) => ({ key: String(r), label: formatRate(r) }))}
                onChange={(k) => update(l.key, { gst_rate_bp: Number(k) })}
                searchable={false}
              />
            ) : null}
            {purchaseSide ? (
              <Row gap={space.sm}>
                <View style={{ flex: 1 }}>
                  <Field label={tr('bill.batch')} value={l.batch_no} onChangeText={(v) => update(l.key, { batch_no: v })} placeholder={tr('common.optional')} />
                </View>
                <View style={{ flex: 1 }}>
                  <Field label={tr('bill.expiry')} value={l.expiry_date} onChangeText={(v) => update(l.key, { expiry_date: v })} placeholder="YYYY-MM-DD" />
                </View>
              </Row>
            ) : null}
            {built.problems[l.key] ? <T tone="danger" size="small">{built.problems[l.key]}</T> : null}
            {short ? <Badge label={tr('bill.onlyInStock', { qty: `${formatQty(l.stock!)} ${l.unit}` })} tone="warning" /> : null}
            {lt ? (
              <Row style={{ justifyContent: 'space-between', marginTop: space.xs }}>
                <T size="small" tone="muted">
                  {tr('bill.lineTaxable', { amount: formatINR(lt.taxable) })}{lt.cgst + lt.sgst + lt.igst ? ` · GST ${formatINR(lt.cgst + lt.sgst + lt.igst)}` : ''}
                </T>
                <T weight="700">{formatINR(lt.total)}</T>
              </Row>
            ) : null}
          </Card>
        );
      })}

      {business.gst_scheme === 'regular' ? (
        <View style={{ marginTop: space.md }}>
          <Toggle label={tr('bill.ratesIncludeGst')} value={inclusive} onChange={setInclusive} hint={tr('bill.ratesIncludeGstHint')} />
        </View>
      ) : null}

      <SectionTitle action={tr('bill.addCharge')} onAction={() => setCharges((x) => [...x, { key: newKey(), label: tr('bill.delivery'), amount: '', rate: 0 }])}>{tr('bill.otherCharges')}</SectionTitle>
      {charges.map((ch) => (
        <Row key={ch.key} gap={space.sm}>
          <View style={{ flex: 1.4 }}>
            <Field label={tr('bill.charge')} value={ch.label} onChangeText={(v) => setCharges((x) => x.map((y) => (y.key === ch.key ? { ...y, label: v } : y)))} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label={tr('bill.amount')} value={ch.amount} keyboardType="decimal-pad" onChangeText={(v) => setCharges((x) => x.map((y) => (y.key === ch.key ? { ...y, amount: v } : y)))} />
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={tr('common.remove')} onPress={() => setCharges((x) => x.filter((y) => y.key !== ch.key))} hitSlop={12}>
            <T tone="danger">✕</T>
          </Pressable>
        </Row>
      ))}

      {t ? (
        <Card style={{ marginTop: space.lg }}>
          <KV k={tr('money.subtotal')} v={formatINR(t.gross_total)} />
          {t.discount_total ? <KV k={tr('money.discount')} v={`−${formatINR(t.discount_total)}`} /> : null}
          {t.charges_total ? <KV k={tr('money.charges')} v={formatINR(t.charges_total)} /> : null}
          <KV k={tr('money.taxable')} v={formatINR(t.taxable_total)} />
          {preview?.charge_tax ? (
            preview.interstate ? (
              <KV k="IGST" v={formatINR(t.igst_total)} />
            ) : (
              <>
                <KV k="CGST" v={formatINR(t.cgst_total)} />
                <KV k={preview.sgst_label} v={formatINR(t.sgst_total)} />
              </>
            )
          ) : null}
          {t.cess_total ? <KV k={tr('money.cess')} v={formatINR(t.cess_total)} /> : null}
          {t.round_off ? <KV k={tr('money.roundOff')} v={formatINR(t.round_off)} /> : null}
          <KV k={tr('money.total')} v={formatINR(t.grand_total)} strong />
          <T size="caption" tone="muted" style={{ marginTop: space.xs }}>{preview?.amount_in_words}</T>
          {preview && !preview.charge_tax ? <Badge label={tr('bill.noGst', { title: preview.title })} /> : null}
          {preview?.charge_tax ? <T size="caption" tone="muted">{tr(preview.interstate ? 'bill.interstate' : 'bill.intrastate')}{preview.place_of_supply ? ` · ${tr('bill.placeOfSupply', { code: preview.place_of_supply })}` : ''}</T> : null}
        </Card>
      ) : null}
      <ErrorBox message={previewError} />

      {spec?.payment_direction && !params.edit ? (
        <>
          <SectionTitle
            action={tr('bill.addPayment')}
            onAction={() => setSplits((x) => [...x, { key: newKey(), mode: 'cash', amount: x.length === 0 && t ? paiseToInput(t.grand_total) : '', reference: '' }])}
          >
            {tr(spec.payment_direction === 'in' ? 'bill.paymentReceivedNow' : 'bill.paymentMadeNow')}
          </SectionTitle>
          {splits.length === 0 ? <T size="small" tone="muted">{tr('bill.noPaymentYet')}</T> : null}
          {splits.map((p) => (
            <Card key={p.key} style={{ marginBottom: space.sm }}>
              <Chips value={p.mode} options={modes.map((m) => ({ key: m, label: m.toUpperCase() }))} onChange={(m) => setSplits((x) => x.map((y) => (y.key === p.key ? { ...y, mode: m } : y)))} />
              <Row gap={space.sm}>
                <View style={{ flex: 1 }}>
                  <Field label={tr('bill.amount')} value={p.amount} keyboardType="decimal-pad" onChangeText={(v) => setSplits((x) => x.map((y) => (y.key === p.key ? { ...y, amount: v } : y)))} />
                </View>
                <View style={{ flex: 1 }}>
                  <Field label={tr(p.mode === 'upi' ? 'bill.upiRef' : p.mode === 'cheque' ? 'bill.chequeNo' : 'bill.reference')} value={p.reference} onChangeText={(v) => setSplits((x) => x.map((y) => (y.key === p.key ? { ...y, reference: v } : y)))} />
                </View>
              </Row>
              {p.mode === 'upi' ? <T size="caption" tone="muted">{tr('bill.upiWarning')}</T> : null}
              <Pressable accessibilityRole="button" onPress={() => setSplits((x) => x.filter((y) => y.key !== p.key))}>
                <T tone="danger" size="small">{tr('bill.removePayment')}</T>
              </Pressable>
            </Card>
          ))}
          {t && paidNow > 0 ? (
            <KV k={tr(paidNow >= t.grand_total ? 'bill.fullyPaid' : 'bill.balanceOnCredit')} v={paidNow >= t.grand_total ? formatINR(paidNow) : formatINR(t.grand_total - paidNow)} tone={paidNow > t.grand_total ? 'danger' : undefined} />
          ) : null}
        </>
      ) : null}

      <SectionTitle>{tr('common.notes')}</SectionTitle>
      <Field label={tr('bill.notesLabel')} value={notes} onChangeText={setNotes} multiline />

      <PartyPicker
        visible={partyPicker}
        kind={purchaseSide ? 'supplier' : 'customer'}
        onClose={() => setPartyPicker(false)}
        onPick={(p) => {
          setParty({ id: p.id, name: p.name, phone: p.phone ?? '', detail: [p.phone, p.gstin ? `GSTIN ${p.gstin}` : null, p.balance ? `Balance ${formatINR(p.balance)}` : null].filter(Boolean).join(' · ') });
          setPartyPicker(false);
        }}
      />
      <ProductPicker visible={productPicker} purchase={purchaseSide} onClose={() => setProductPicker(false)} onPick={(p) => addProduct(p)} />
    </Screen>
  );
}

function useSearch<T>(visible: boolean, load: (q: string) => Promise<T[]>) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => {
    if (!visible) return;
    const h = setTimeout(() => {
      load(q).then(setItems).catch(() => setItems([]));
    }, 150);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, visible]);
  return { q, setQ, items };
}

function SearchModal<T extends { id: string }>({ visible, title, onClose, load, render, onPick, footer }: {
  visible: boolean;
  title: string;
  onClose: () => void;
  load: (q: string) => Promise<T[]>;
  render: (t: T) => { label: string; sub?: string };
  onPick: (t: T) => void;
  footer?: React.ReactNode;
}) {
  const { q, setQ, items } = useSearch(visible, load);
  const { c } = useTheme();
  const options = items.map((i) => ({ key: i.id, ...render(i) }));
  return (
    <PickerModal
      visible={visible}
      title={title}
      options={options}
      searchable={false}
      onClose={onClose}
      onPick={(k) => {
        const it = items.find((i) => i.id === k);
        if (it) onPick(it);
      }}
      footer={
        <View style={{ gap: space.sm }}>
          <Field label="Search" value={q} onChangeText={setQ} autoFocus placeholder="Name, code, phone…" style={{ borderRadius: radius.md, color: c.text }} />
          {footer}
        </View>
      }
    />
  );
}

export function PartyPicker({ visible, kind, onClose, onPick }: { visible: boolean; kind: 'customer' | 'supplier'; onClose: () => void; onPick: (p: Party) => void }) {
  const s = useSession();
  return (
    <SearchModal<Party>
      visible={visible}
      title={kind === 'customer' ? 'Customer' : 'Supplier'}
      onClose={onClose}
      load={(q) => api.parties.list(s.biz, { kind, search: q || undefined, limit: 50 })}
      render={(p) => ({ label: p.name, sub: [p.phone, p.balance ? `${p.balance > 0 ? 'Owes' : 'Advance'} ${formatINR(Math.abs(p.balance))}` : null].filter(Boolean).join(' · ') })}
      onPick={onPick}
      footer={
        <Button
          title={`New ${kind}`}
          variant="secondary"
          onPress={() => {
            onClose();
            router.push(routes.party('new', kind));
          }}
        />
      }
    />
  );
}

function ProductPicker({ visible, purchase, onClose, onPick }: { visible: boolean; purchase: boolean; onClose: () => void; onPick: (p: Product) => void }) {
  const s = useSession();
  return (
    <SearchModal<Product>
      visible={visible}
      title="Add item"
      onClose={onClose}
      load={(q) => api.products.list(s.biz, { search: q || undefined, limit: 50 })}
      render={(p) => ({
        label: p.name,
        sub: [formatINR(purchase ? p.purchase_price : p.selling_price), p.track_stock ? `Stock ${formatQty(p.stock)} ${p.unit}` : p.kind === 'service' ? 'Service' : null, p.barcode].filter(Boolean).join(' · '),
      })}
      onPick={onPick}
      footer={<Button title="New product" variant="secondary" onPress={() => { onClose(); router.push(routes.product('new')); }} />}
    />
  );
}
