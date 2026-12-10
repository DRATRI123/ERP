/**
 * CSV import for products and customers/suppliers: pick a file, map columns, preview with
 * duplicate and invalid rows flagged, then import only the good rows in one transaction.
 * (Excel users: save the sheet as CSV first — .xlsx is not read directly.)
 */
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router, Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { SelectField } from '../components/pickers';
import { Badge, Button, Card, Chips, ErrorBox, KV, Screen, SectionTitle, T } from '../components/ui';
import { errorMessage } from '../hooks/useEngine';
import type { ImportPreview, PartyInput, ProductInput } from '../models/types';
import { api } from '../services/engine';
import { useSession } from '../state/session';
import { space } from '../theme';
import { guessMapping, parseCsv } from '../utilities/csv';
import { parseQty, parseRate, parseRupees } from '../utilities/money';

type Kind = 'products' | 'customers' | 'suppliers';

const PRODUCT_FIELDS = [
  { key: 'name', label: 'Name *', aliases: ['name', 'item', 'itemname', 'product', 'productname', 'description'] },
  { key: 'selling_price', label: 'Selling price', aliases: ['sellingprice', 'price', 'rate', 'saleprice', 'sp'] },
  { key: 'purchase_price', label: 'Purchase price', aliases: ['purchaseprice', 'cost', 'costprice', 'pp', 'buyprice'] },
  { key: 'mrp', label: 'MRP', aliases: ['mrp'] },
  { key: 'gst', label: 'GST %', aliases: ['gst', 'gstrate', 'tax', 'taxrate', 'gstpercent'] },
  { key: 'hsn_sac', label: 'HSN/SAC', aliases: ['hsn', 'hsncode', 'sac', 'hsnsac'] },
  { key: 'unit', label: 'Unit', aliases: ['unit', 'uom'] },
  { key: 'barcode', label: 'Barcode', aliases: ['barcode', 'ean', 'upc'] },
  { key: 'sku', label: 'SKU / code', aliases: ['sku', 'code', 'itemcode'] },
  { key: 'category', label: 'Category', aliases: ['category', 'group'] },
  { key: 'opening_stock', label: 'Opening stock', aliases: ['stock', 'openingstock', 'qty', 'quantity'] },
  { key: 'min_stock', label: 'Low-stock level', aliases: ['minstock', 'reorderlevel', 'lowstock'] },
];
const PARTY_FIELDS = [
  { key: 'name', label: 'Name *', aliases: ['name', 'customer', 'customername', 'party', 'partyname', 'supplier'] },
  { key: 'phone', label: 'Phone', aliases: ['phone', 'mobile', 'contact', 'phoneno', 'mobileno'] },
  { key: 'email', label: 'Email', aliases: ['email', 'mail'] },
  { key: 'gstin', label: 'GSTIN', aliases: ['gstin', 'gst', 'gstno'] },
  { key: 'address', label: 'Address', aliases: ['address'] },
  { key: 'city', label: 'City', aliases: ['city'] },
  { key: 'pincode', label: 'PIN code', aliases: ['pincode', 'pin', 'zip'] },
  { key: 'opening_balance', label: 'Opening balance (+ owes you)', aliases: ['openingbalance', 'balance', 'opening'] },
];

interface Built<T> {
  rows: T[];
  /** CSV row number (1-based, after the header) of each built row */
  csvRow: number[];
  localErrors: { row: number; errors: string[] }[];
}

function buildProducts(data: string[][], map: Record<string, number | null>, gstRegistered: boolean): Built<ProductInput> {
  const out: Built<ProductInput> = { rows: [], csvRow: [], localErrors: [] };
  data.forEach((r, i) => {
    const get = (k: string) => (map[k] !== null && map[k] !== undefined ? (r[map[k]!] ?? '').trim() : '');
    const errors: string[] = [];
    const money = (k: string, label: string) => {
      const t = get(k);
      if (!t) return 0;
      const v = parseRupees(t);
      if (v === null) errors.push(`${label} "${t}" is not a number`);
      return v ?? 0;
    };
    const sp = money('selling_price', 'Selling price');
    const pp = money('purchase_price', 'Purchase price');
    const mrp = money('mrp', 'MRP');
    const gstText = get('gst');
    const gst = gstText ? parseRate(gstText) : gstRegistered ? null : 0;
    if (gstText && gst === null) errors.push(`GST "${gstText}" is not a rate`);
    const stockText = get('opening_stock');
    const stock = stockText ? parseQty(stockText) : 0;
    if (stock === null) errors.push(`Stock "${stockText}" is not a quantity`);
    const minText = get('min_stock');
    const min = minText ? parseQty(minText) : 0;
    if (min === null) errors.push(`Low-stock level "${minText}" is not a quantity`);
    if (errors.length) return out.localErrors.push({ row: i + 1, errors });
    out.rows.push({
      name: get('name'),
      selling_price: sp,
      purchase_price: pp,
      mrp,
      gst_rate_bp: gst ?? 0,
      hsn_sac: get('hsn_sac') || null,
      unit: get('unit') || 'pcs',
      barcode: get('barcode') || null,
      sku: get('sku') || null,
      category: get('category') || null,
      opening_stock: stock ?? 0,
      min_stock: min ?? 0,
      track_stock: true,
    });
    out.csvRow.push(i + 1);
  });
  return out;
}

function buildParties(data: string[][], map: Record<string, number | null>, kind: 'customer' | 'supplier'): Built<PartyInput> {
  const out: Built<PartyInput> = { rows: [], csvRow: [], localErrors: [] };
  data.forEach((r, i) => {
    const get = (k: string) => (map[k] !== null && map[k] !== undefined ? (r[map[k]!] ?? '').trim() : '');
    const obText = get('opening_balance');
    const ob = obText ? parseRupees(obText) : 0;
    if (ob === null) return out.localErrors.push({ row: i + 1, errors: [`Opening balance "${obText}" is not a number`] });
    out.rows.push({
      kind,
      name: get('name'),
      phone: get('phone') || null,
      email: get('email') || null,
      gstin: get('gstin').toUpperCase() || null,
      address: get('address') || null,
      city: get('city') || null,
      pincode: get('pincode') || null,
      opening_balance: kind === 'customer' ? ob : -ob,
    });
    out.csvRow.push(i + 1);
  });
  return out;
}

export function ImportScreen() {
  const s = useSession();
  const [kind, setKind] = useState<Kind>('products');
  const [fileName, setFileName] = useState<string | null>(null);
  const [table, setTable] = useState<string[][] | null>(null);
  const [map, setMap] = useState<Record<string, number | null>>({});
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<number | null>(null);
  const fields = kind === 'products' ? PRODUCT_FIELDS : PARTY_FIELDS;
  const headers = table?.[0] ?? [];
  const data = useMemo(() => table?.slice(1) ?? [], [table]);

  const built = useMemo(() => {
    if (!table) return null;
    return kind === 'products' ? buildProducts(data, map, s.business?.gst_scheme === 'regular') : buildParties(data, map, kind === 'customers' ? 'customer' : 'supplier');
  }, [table, data, map, kind, s.business]);

  const pick = async () => {
    setError(null);
    setPreview(null);
    setAdded(null);
    const r = await DocumentPicker.getDocumentAsync({ type: ['text/csv', 'text/comma-separated-values', 'text/plain', 'application/vnd.ms-excel'], copyToCacheDirectory: true });
    if (r.canceled || !r.assets[0]) return;
    try {
      const text = await new File(r.assets[0].uri).text();
      const rows = parseCsv(text);
      if (rows.length < 2) throw new Error('The file has no data rows');
      if (rows.length > 20001) throw new Error('Import at most 20,000 rows at a time');
      setFileName(r.assets[0].name);
      setTable(rows);
      setMap(guessMapping(rows[0], fields));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const check = async () => {
    if (!built) return;
    setBusy(true);
    setError(null);
    try {
      if (map.name === null || map.name === undefined) throw new Error('Choose which column holds the name');
      setPreview(
        kind === 'products'
          ? await api.imports.previewProducts(s.biz, built.rows as ProductInput[])
          : await api.imports.previewParties(s.biz, built.rows as PartyInput[]),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    if (!built) return;
    setBusy(true);
    setError(null);
    try {
      const r = kind === 'products' ? await api.imports.commitProducts(s.biz, built.rows as ProductInput[]) : await api.imports.commitParties(s.biz, built.rows as PartyInput[]);
      setAdded(r.added);
      setPreview(null);
      s.touch();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const columnOptions = [{ key: '-1', label: '— not in file —' }, ...headers.map((h, i) => ({ key: String(i), label: h || `Column ${i + 1}` }))];
  const problems = [
    ...(built?.localErrors ?? []),
    ...(preview?.rows ?? []).filter((r) => !r.ok).map((r) => ({ row: built?.csvRow[r.row - 1] ?? r.row, errors: r.duplicate && !r.errors.length ? ['Already exists (duplicate)'] : r.errors })),
  ].sort((a, b) => a.row - b.row);

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Import from CSV' }} />
      <Chips value={kind} onChange={(k) => { setKind(k); setTable(null); setPreview(null); setAdded(null); }} options={[{ key: 'products', label: 'Products' }, { key: 'customers', label: 'Customers' }, { key: 'suppliers', label: 'Suppliers' }]} />
      <T size="small" tone="muted" style={{ marginBottom: space.md }}>
        Use a CSV file with a header row. From Excel or Google Sheets choose “Save as / Download → CSV”. Amounts in rupees, GST as a
        percentage (18 or 18%).
      </T>
      <ErrorBox message={error} />
      <Button title={fileName ? `File: ${fileName}` : 'Choose CSV file…'} variant="secondary" onPress={() => void pick()} />

      {added !== null ? (
        <Card style={{ marginTop: space.lg }}>
          <Badge label={`${added} imported`} tone="success" />
          <Button title="Done" style={{ marginTop: space.md }} onPress={() => router.back()} />
        </Card>
      ) : null}

      {table ? (
        <>
          <SectionTitle>{`Columns (${data.length} rows)`}</SectionTitle>
          {fields.map((f) => (
            <SelectField
              key={f.key}
              label={f.label}
              value={map[f.key] === null || map[f.key] === undefined ? '-1' : String(map[f.key])}
              options={columnOptions}
              searchable={false}
              onChange={(k) => {
                setPreview(null);
                setMap((m) => ({ ...m, [f.key]: k === '-1' ? null : Number(k) }));
              }}
            />
          ))}
          <Button title="Check rows" onPress={() => void check()} loading={busy && !preview} />
        </>
      ) : null}

      {preview && built ? (
        <Card style={{ marginTop: space.lg }}>
          <KV k="Rows in file" v={String(data.length)} />
          <KV k="Ready to import" v={String(preview.valid)} tone="success" />
          <KV k="Duplicates (skipped)" v={String(preview.duplicates)} tone={preview.duplicates ? 'warning' : undefined} />
          <KV k="Invalid (skipped)" v={String(preview.invalid + built.localErrors.length)} tone={preview.invalid + built.localErrors.length ? 'danger' : undefined} />
          {problems.slice(0, 50).map((p) => (
            <View key={p.row} style={{ marginTop: space.xs }}>
              <T size="small" tone="danger">Row {p.row}: {p.errors.join('; ')}</T>
            </View>
          ))}
          {problems.length > 50 ? <T size="small" tone="muted">…and {problems.length - 50} more</T> : null}
          <Button title={`Import ${preview.valid} rows`} style={{ marginTop: space.md }} onPress={() => void commit()} loading={busy} disabled={preview.valid === 0} />
        </Card>
      ) : null}
    </Screen>
  );
}
