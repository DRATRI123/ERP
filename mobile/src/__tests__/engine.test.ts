import { api, call, EngineError, setTransport } from '../services/engine';
import { cellText, isMoneyColumn } from '../services/exports';

describe('engine client', () => {
  afterEach(() => setTransport(null));

  it('fails clearly when the native engine is missing', async () => {
    setTransport(null);
    await expect(call('engine.info')).rejects.toMatchObject({ code: 'no_engine' });
  });

  it('sends JSON and unwraps the envelope', async () => {
    const seen: [string, unknown][] = [];
    setTransport(async (m, p) => {
      seen.push([m, JSON.parse(p)]);
      return JSON.stringify({ data: { id: 'x', name: 'Tulsi' }, ok: true });
    });
    const p = await api.products.get({ business_id: 'b1' }, 'x');
    expect(p).toEqual({ id: 'x', name: 'Tulsi' });
    expect(seen).toEqual([['product.get', { business_id: 'b1', id: 'x' }]]);
  });

  it('turns engine errors into EngineError with the field', async () => {
    setTransport(async () => JSON.stringify({ ok: false, error: { code: 'validation', message: 'GSTIN check digit is wrong', field: 'gstin' } }));
    const e = await api.business.create({ name: 'x', state_code: '24' }).catch((x) => x);
    expect(e).toBeInstanceOf(EngineError);
    expect(e.field).toBe('gstin');
    expect(e.message).toBe('GSTIN check digit is wrong');
  });

  it('rejects unreadable answers', async () => {
    setTransport(async () => 'not json');
    await expect(call('x')).rejects.toMatchObject({ code: 'internal' });
  });

  it('only sends restore with explicit confirmation', async () => {
    let payload: Record<string, unknown> = {};
    setTransport(async (_m, p) => {
      payload = JSON.parse(p);
      return JSON.stringify({ ok: true, data: { restored: true, previous_copy: '/x' } });
    });
    await api.backup.restore('/b.bcbk', 'secret pass');
    expect(payload.confirm).toBe(true);
  });
});

describe('report formatting', () => {
  it('recognises money, quantity and count columns', () => {
    expect(isMoneyColumn('grand_total')).toBe(true);
    expect(isMoneyColumn('taxable')).toBe(true);
    expect(isMoneyColumn('documents')).toBe(false);
    expect(isMoneyColumn('qty_milli')).toBe(false);
    expect(isMoneyColumn('party_gstin')).toBe(false);
    expect(cellText('grand_total', 123456)).toBe('1,234.56');
    expect(cellText('qty_milli', 1500)).toBe('1.5');
    expect(cellText('rate_bp', 1800)).toBe('18%');
    expect(cellText('doc_date', '2026-12-10')).toBe('10 Dec 2026');
  });
});
