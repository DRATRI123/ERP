import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';

import { ConfirmDialog } from '../components/pickers';
import { Badge, Button, Card, Divider, ErrorBox, KV, ListItem, Loading, Row, Screen, SectionTitle, T } from '../components/ui';
import { errorMessage, useEngineQuery } from '../hooks/useEngine';
import { useT } from '../i18n/context';
import type { UiKey } from '../i18n/ui';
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

const CONVERSIONS: Partial<Record<DocType, { to: DocType; label: UiKey }[]>> = {
  estimate: [{ to: 'sales_invoice', label: 'doc.toInvoice' }],
  quotation: [{ to: 'sales_invoice', label: 'doc.toInvoice' }],
  proforma: [{ to: 'sales_invoice', label: 'doc.toInvoice' }],
  delivery_challan: [{ to: 'sales_invoice', label: 'doc.toInvoice' }],
  sales_invoice: [
    { to: 'credit_note', label: 'doc.toCreditNote' },
    { to: 'delivery_challan', label: 'doc.toChallan' },
  ],
  purchase_invoice: [{ to: 'debit_note', label: 'doc.toDebitNote' }],
  purchase_order: [{ to: 'purchase_invoice', label: 'doc.toPurchaseBill' }],
};

export function DocumentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useSession();
  const { tr, docName } = useT();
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
            <T size="small" tone="muted">{docName(doc.doc_type)} · {formatDate(doc.doc_date)}{doc.revision > 1 ? ` · ${tr('doc.revision', { n: doc.revision })}` : ''}</T>
            <T size="title">{doc.party_name}</T>
            {doc.party_phone ? <T tone="muted">{doc.party_phone}</T> : null}
            {doc.party_gstin ? <T tone="muted">GSTIN {doc.party_gstin}</T> : null}
          </View>
          {statusBadge(doc, tr)}
        </Row>
        <Divider />
        <T size="display">{formatINR(doc.grand_total)}</T>
        {doc.payment_status !== 'n/a' && live ? (
          <Row style={{ marginTop: space.xs }}>
            <T tone="success">{tr('money.paidAmount', { amount: formatINR(doc.amount_paid) })}</T>
            {doc.balance_due > 0 ? <T tone="danger">{tr('money.dueAmount', { amount: formatINR(doc.balance_due) })}</T> : null}
          </Row>
        ) : null}
        {doc.due_date && doc.balance_due > 0 ? <T size="small" tone="muted">{tr('money.dueBy', { date: formatDate(doc.due_date) })}</T> : null}
        {doc.status === 'cancelled' ? <T tone="danger" style={{ marginTop: space.sm }}>{tr('doc.cancelledOn', { date: formatDate(doc.cancelled_at), reason: doc.cancel_reason ?? '' })}</T> : null}
      </Card>

      <View style={{ gap: space.sm, marginTop: space.lg }}>
        <Row gap={space.sm}>
          <Button title={tr('doc.sharePdf')} style={{ flex: 1 }} loading={busy === 'share'} onPress={() => void run('share', () => shareDocument(doc, business))} />
          <Button title={tr('doc.print')} variant="secondary" style={{ flex: 1 }} loading={busy === 'print'} onPress={() => void run('print', () => printDocument(doc, business))} />
        </Row>
        {printer ? (
          <Button
            title={tr('doc.printOn', { name: printer.name })}
            variant="secondary"
            loading={busy === 'bt'}
            onPress={() => void run('bt', async () => printReceipt(doc, business, printer, (await loadInvoicePrefs(business.id)).footer))}
          />
        ) : null}
        <Button title={tr('doc.whatsapp')} variant="secondary" onPress={() => void run('wa', () => whatsappSummary(doc, business))} />
        {live && spec?.payment_direction && doc.balance_due > 0 ? (
          <Button
            title={tr(spec.payment_direction === 'in' ? 'doc.recordReceived' : 'doc.recordMade')}
            variant="secondary"
            onPress={() => router.push(routes.payment({ party: doc.party_id ?? undefined, direction: spec.payment_direction!, document: doc.id }))}
          />
        ) : null}
        {live
          ? (CONVERSIONS[doc.doc_type] ?? []).map((cv) => (
              <Button key={cv.to} title={tr(cv.label)} variant="ghost" onPress={() => router.push(routes.newBill(cv.to, { from: doc.id }))} />
            ))
          : null}
      </View>

      {doc.converted_to?.length ? (
        <>
          <SectionTitle>{tr('doc.madeFrom')}</SectionTitle>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {doc.converted_to.map((d) => (
              <ListItem
                key={d.id}
                title={`${docName(d.doc_type)} ${d.number}`}
                subtitle={formatDate(d.doc_date)}
                right={formatINR(d.grand_total)}
                onPress={() => router.push(routes.document(d.id))}
              />
            ))}
          </Card>
        </>
      ) : null}

      <SectionTitle>{tr('common.items')}</SectionTitle>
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
          <ListItem key={l.id} title={l.description} subtitle={tr('doc.charge')} right={formatINR(l.total)} />
        ))}
      </Card>

      <Card style={{ marginTop: space.md }}>
        <KV k={tr('money.subtotal')} v={formatINR(doc.gross_total)} />
        {doc.discount_total ? <KV k={tr('money.discount')} v={`−${formatINR(doc.discount_total)}`} /> : null}
        <KV k={tr('money.taxable')} v={formatINR(doc.taxable_total)} />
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
        {doc.cess_total ? <KV k={tr('money.cess')} v={formatINR(doc.cess_total)} /> : null}
        {doc.round_off ? <KV k={tr('money.roundOff')} v={formatINR(doc.round_off)} /> : null}
        <KV k={tr('money.total')} v={formatINR(doc.grand_total)} strong />
        <T size="caption" tone="muted">{doc.amount_in_words}</T>
        {doc.place_of_supply ? <T size="caption" tone="muted">{tr('doc.placeOfSupply', { name: doc.place_of_supply_name ?? '', code: doc.place_of_supply })}</T> : null}
      </Card>

      {payments.data && payments.data.length ? (
        <>
          <SectionTitle>{tr('common.payments')}</SectionTitle>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {payments.data.map((p) => {
              const alloc = p.allocations.find((a) => a.document_id === doc.id);
              return (
                <ListItem
                  key={p.id}
                  title={`${p.mode.toUpperCase()}${p.reference ? ` · ${p.reference}` : ''}`}
                  subtitle={`${formatDate(p.date)}${p.status === 'void' ? ` · ${tr('doc.void')}` : ''}${alloc?.released ? ` · ${tr('doc.released')}` : ''}`}
                  right={formatINR(alloc?.amount ?? p.amount)}
                  tone={p.status === 'void' ? 'muted' : 'success'}
                  onPress={() =>
                    p.status === 'active'
                      ? Alert.alert(tr('doc.payment'), `${formatINR(p.amount)} · ${formatDate(p.date)}`, [
                          { text: tr('doc.close') },
                          {
                            text: tr('doc.voidPayment'),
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
          <SectionTitle>{tr('common.notes')}</SectionTitle>
          <T>{doc.notes}</T>
        </>
      ) : null}

      {live ? (
        <View style={{ marginTop: space.xl, gap: space.sm }}>
          <Button title={tr('doc.edit')} variant="ghost" onPress={() => router.push(routes.newBill(doc.doc_type, { edit: doc.id }))} />
          <Button title={tr('doc.cancelDoc')} variant="ghost" onPress={() => setCancelOpen(true)} />
          <T size="caption" tone="muted" align="center">{tr('doc.neverDeleted')}</T>
        </View>
      ) : null}
      <Badge label={tr('doc.created', { date: formatDate(doc.created_at) })} />

      <ConfirmDialog
        visible={cancelOpen}
        busy={busy === 'cancel'}
        title={tr('doc.cancelTitle', { number: doc.number })}
        message={tr('doc.cancelMessage')}
        confirmLabel={tr('doc.cancelConfirm')}
        destructive
        withReason
        onCancel={() => setCancelOpen(false)}
        onConfirm={(r) => void cancel(r)}
      />
    </Screen>
  );
}
