import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';

import { ConfirmDialog } from '../components/pickers';
import { Badge, Button, Card, Divider, ErrorBox, KV, ListItem, Loading, Row, Screen, SectionTitle, T } from '../components/ui';
import { errorMessage, useEngineQuery } from '../hooks/useEngine';
import { DOC_TYPE_NAMES } from '../i18n/invoice';
import type { DocType } from '../models/types';
import { routes } from '../navigation/routes';
import { api } from '../services/engine';
import { printDocument, shareDocument, whatsappSummary } from '../services/pdf';
import { loadInvoicePrefs } from '../services/prefs';
import { loadPrinter, printerAvailable, printReceipt, type PrinterPrefs } from '../services/printer';
import { useSession } from '../state/session';
import { space } from '../theme';
import { formatDate } from '../utilities/dates';
import { formatINR, formatQty, formatRate } from '../utilities/money';
import { statusBadge } from './BillingScreen';

const CONVERSIONS: Partial<Record<DocType, { to: DocType; label: string }[]>> = {
  estimate: [{ to: 'sales_invoice', label: 'Convert to invoice' }],
  quotation: [{ to: 'sales_invoice', label: 'Convert to invoice' }],
  proforma: [{ to: 'sales_invoice', label: 'Convert to invoice' }],
  delivery_challan: [{ to: 'sales_invoice', label: 'Convert to invoice' }],
  sales_invoice: [
    { to: 'credit_note', label: 'Sales return / credit note' },
    { to: 'delivery_challan', label: 'Make delivery challan' },
  ],
  purchase_invoice: [{ to: 'debit_note', label: 'Purchase return / debit note' }],
  purchase_order: [{ to: 'purchase_invoice', label: 'Goods received: make purchase bill' }],
};

export function DocumentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useSession();
  const { data: doc, error } = useEngineQuery(() => api.documents.get(s.biz, id), [id]);
  const payments = useEngineQuery(() => api.payments.list(s.biz, { document_id: id, limit: 100 }), [id]);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [printer, setPrinter] = useState<PrinterPrefs | null>(null);

  useEffect(() => {
    if (printerAvailable()) void loadPrinter().then(setPrinter).catch(() => setPrinter(null));
  }, []);

  if (error) return <Screen><ErrorBox message={error} /></Screen>;
  if (!doc || !s.business) return <Loading />;
  const business = s.business;
  const spec = s.constants?.doc_types.find((d) => d.code === doc.doc_type);

  const run = async (name: string, f: () => Promise<void>) => {
    setBusy(name);
    setActionError(null);
    try {
      await f();
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const cancel = (reason: string) =>
    run('cancel', async () => {
      setCancelOpen(false);
      await api.documents.cancel(s.biz, doc.id, reason);
      s.touch();
    });

  const live = doc.status === 'final';
  const items = doc.lines.filter((l) => !l.is_charge);
  const charges = doc.lines.filter((l) => l.is_charge);

  return (
    <Screen>
      <Stack.Screen options={{ title: `${doc.title} ${doc.number}` }} />
      <ErrorBox message={actionError} />
      <Card>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <T size="small" tone="muted">{DOC_TYPE_NAMES[doc.doc_type]} · {formatDate(doc.doc_date)}{doc.revision > 1 ? ` · revision ${doc.revision}` : ''}</T>
            <T size="title">{doc.party_name}</T>
            {doc.party_phone ? <T tone="muted">{doc.party_phone}</T> : null}
            {doc.party_gstin ? <T tone="muted">GSTIN {doc.party_gstin}</T> : null}
          </View>
          {statusBadge(doc)}
        </Row>
        <Divider />
        <T size="display">{formatINR(doc.grand_total)}</T>
        {doc.payment_status !== 'n/a' && live ? (
          <Row style={{ marginTop: space.xs }}>
            <T tone="success">Paid {formatINR(doc.amount_paid)}</T>
            {doc.balance_due > 0 ? <T tone="danger">Due {formatINR(doc.balance_due)}</T> : null}
          </Row>
        ) : null}
        {doc.due_date && doc.balance_due > 0 ? <T size="small" tone="muted">Due by {formatDate(doc.due_date)}</T> : null}
        {doc.status === 'cancelled' ? <T tone="danger" style={{ marginTop: space.sm }}>Cancelled {formatDate(doc.cancelled_at)} — {doc.cancel_reason}</T> : null}
      </Card>

      <View style={{ gap: space.sm, marginTop: space.lg }}>
        <Row gap={space.sm}>
          <Button title="Share PDF" style={{ flex: 1 }} loading={busy === 'share'} onPress={() => void run('share', () => shareDocument(doc, business))} />
          <Button title="Print" variant="secondary" style={{ flex: 1 }} loading={busy === 'print'} onPress={() => void run('print', () => printDocument(doc, business))} />
        </Row>
        {printer ? (
          <Button
            title={`Print receipt on ${printer.name}`}
            variant="secondary"
            loading={busy === 'bt'}
            onPress={() => void run('bt', async () => printReceipt(doc, business, printer, (await loadInvoicePrefs(business.id)).footer))}
          />
        ) : null}
        <Button title="Message on WhatsApp" variant="secondary" onPress={() => void run('wa', () => whatsappSummary(doc, business))} />
        {live && spec?.payment_direction && doc.balance_due > 0 ? (
          <Button
            title={spec.payment_direction === 'in' ? 'Record payment received' : 'Record payment made'}
            variant="secondary"
            onPress={() => router.push(routes.payment({ party: doc.party_id ?? undefined, direction: spec.payment_direction!, document: doc.id }))}
          />
        ) : null}
        {live
          ? (CONVERSIONS[doc.doc_type] ?? []).map((cv) => (
              <Button key={cv.to} title={cv.label} variant="ghost" onPress={() => router.push(routes.newBill(cv.to, { from: doc.id }))} />
            ))
          : null}
      </View>

      {doc.converted_to?.length ? (
        <>
          <SectionTitle>Made from this {DOC_TYPE_NAMES[doc.doc_type].toLowerCase()}</SectionTitle>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {doc.converted_to.map((d) => (
              <ListItem
                key={d.id}
                title={`${DOC_TYPE_NAMES[d.doc_type] ?? d.doc_type} ${d.number}`}
                subtitle={formatDate(d.doc_date)}
                right={formatINR(d.grand_total)}
                onPress={() => router.push(routes.document(d.id))}
              />
            ))}
          </Card>
        </>
      ) : null}

      <SectionTitle>Items</SectionTitle>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {items.map((l) => (
          <ListItem
            key={l.id}
            title={l.description}
            subtitle={`${formatQty(l.qty)} ${l.unit} × ${formatINR(l.unit_price)}${l.discount ? ` − ${formatINR(l.discount)}` : ''}${doc.tax_mode === 'gst' ? ` · GST ${formatRate(l.gst_rate_bp)}` : ''}${l.batch_no ? ` · batch ${l.batch_no}` : ''}`}
            right={formatINR(l.total)}
          />
        ))}
        {charges.map((l) => (
          <ListItem key={l.id} title={l.description} subtitle="Charge" right={formatINR(l.total)} />
        ))}
      </Card>

      <Card style={{ marginTop: space.md }}>
        <KV k="Subtotal" v={formatINR(doc.gross_total)} />
        {doc.discount_total ? <KV k="Discount" v={`−${formatINR(doc.discount_total)}`} /> : null}
        <KV k="Taxable value" v={formatINR(doc.taxable_total)} />
        {doc.tax_mode === 'gst' ? (
          doc.interstate ? (
            <KV k="IGST" v={formatINR(doc.igst_total)} />
          ) : (
            <>
              <KV k="CGST" v={formatINR(doc.cgst_total)} />
              <KV k={doc.sgst_label} v={formatINR(doc.sgst_total)} />
            </>
          )
        ) : null}
        {doc.cess_total ? <KV k="Cess" v={formatINR(doc.cess_total)} /> : null}
        {doc.round_off ? <KV k="Round off" v={formatINR(doc.round_off)} /> : null}
        <KV k="Total" v={formatINR(doc.grand_total)} strong />
        <T size="caption" tone="muted">{doc.amount_in_words}</T>
        {doc.place_of_supply ? <T size="caption" tone="muted">Place of supply: {doc.place_of_supply_name} ({doc.place_of_supply})</T> : null}
      </Card>

      {payments.data && payments.data.length ? (
        <>
          <SectionTitle>Payments</SectionTitle>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {payments.data.map((p) => {
              const alloc = p.allocations.find((a) => a.document_id === doc.id);
              return (
                <ListItem
                  key={p.id}
                  title={`${p.mode.toUpperCase()}${p.reference ? ` · ${p.reference}` : ''}`}
                  subtitle={`${formatDate(p.date)}${p.status === 'void' ? ' · void' : ''}${alloc?.released ? ' · released' : ''}`}
                  right={formatINR(alloc?.amount ?? p.amount)}
                  tone={p.status === 'void' ? 'muted' : 'success'}
                  onPress={() =>
                    p.status === 'active'
                      ? Alert.alert('Payment', `${formatINR(p.amount)} on ${formatDate(p.date)}`, [
                          { text: 'Close' },
                          {
                            text: 'Void payment',
                            style: 'destructive',
                            onPress: () => void run('void', async () => { await api.payments.void(s.biz, p.id, 'Voided from invoice'); s.touch(); }),
                          },
                        ])
                      : undefined
                  }
                />
              );
            })}
          </Card>
        </>
      ) : null}

      {doc.notes ? (
        <>
          <SectionTitle>Notes</SectionTitle>
          <T>{doc.notes}</T>
        </>
      ) : null}

      {live ? (
        <View style={{ marginTop: space.xl, gap: space.sm }}>
          <Button title="Edit (new revision)" variant="ghost" onPress={() => router.push(routes.newBill(doc.doc_type, { edit: doc.id }))} />
          <Button title="Cancel document…" variant="ghost" onPress={() => setCancelOpen(true)} />
          <T size="caption" tone="muted" align="center">Documents are never deleted. Cancelling reverses stock and accounts and keeps the record.</T>
        </View>
      ) : null}
      <Badge label={`Created ${formatDate(doc.created_at)}`} />

      <ConfirmDialog
        visible={cancelOpen}
        busy={busy === 'cancel'}
        title={`Cancel ${doc.number}?`}
        message="Stock and accounting entries are reversed. Payments linked to it become unallocated credit for the party. The document stays in your records marked cancelled."
        confirmLabel="Cancel document"
        destructive
        withReason
        onCancel={() => setCancelOpen(false)}
        onConfirm={(r) => void cancel(r)}
      />
    </Screen>
  );
}
