import { bootApp, TestApp } from './support/app';
import { Api, makeApi, uuid0 } from './support/http';
import { createWorld, nextIp, World } from './support/world';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('Contacts, products, pipeline and quotes (CPQ)', () => {
  let t: TestApp;
  let api: Api;
  let w: World;
  let at: string;
  let ot: string;
  let contact: any;
  let product: any;
  let opp: any;

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
    at = w.admin.token;
    ot = w.outsider.token;
    contact = (await api.post('/api/v1/contacts', at, { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com', phone: '+15550001', company: 'Analytical' })).body;
  });
  afterAll(() => t.close());

  describe('products and tenant safety', () => {
    it('rejects a client-supplied tenantId', async () => {
      const r = await api.post('/api/v1/products', at, { name: 'Widget', price: 100, tenantId: 'evil' });
      expect(r.status).toBe(400);
    });

    it('creates a product in the caller\'s tenant only', async () => {
      const r = await api.post('/api/v1/products', at, { name: 'Widget', price: 100 });
      expect(r.status).toBe(201);
      product = r.body;
      const foreign = await api.get(`/api/v1/products/${product.id}`, ot);
      expect(foreign.body?.id).toBeUndefined();
    });
  });

  describe('pipeline', () => {
    it('creates a deal in the first stage with its default probability', async () => {
      const r = await api.post('/api/v1/opportunities', at, {
        name: 'Big deal', amount: 5000, contactId: contact.id,
        expectedClose: new Date(Date.now() + 20 * 864e5).toISOString(),
      });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ stage: 'Prospecting', probability: 10 });
      opp = r.body;
    });

    it('moves a deal between stages and updates probability', async () => {
      const r = await api.post(`/api/v1/pipeline/opportunities/${opp.id}/move`, at, { stage: 'proposal' });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ stage: 'Proposal', probability: 50 });
    });

    it('rejects unknown stages and other tenants', async () => {
      expect((await api.post(`/api/v1/pipeline/opportunities/${opp.id}/move`, at, { stage: 'Nope' })).status).toBe(400);
      expect((await api.post(`/api/v1/pipeline/opportunities/${opp.id}/move`, ot, { stage: 'Proposal' })).status).toBe(404);
    });

    it('computes board totals (count, total, weighted)', async () => {
      const r = await api.get('/api/v1/pipeline/board', at);
      const col = r.body.columns.find((c: any) => c.stage === 'Proposal');
      expect(col).toMatchObject({ count: 1, total: 5000, weighted: 2500 });
    });

    it('reports bottlenecks and a weighted forecast', async () => {
      const b = await api.get('/api/v1/pipeline/bottlenecks', at);
      expect(Array.isArray(b.body.stages)).toBe(true);
      const f = await api.get('/api/v1/pipeline/forecast?months=3', at);
      expect(f.body.totals).toMatchObject({ pipeline: 5000, weighted: 2500 });
    });
  });

  describe('quotes and orders', () => {
    let quote: any;

    it('calculates money on the server', async () => {
      const r = await api.post('/api/v1/quotes', at, {
        name: 'Q', opportunityId: opp.id, contactId: contact.id, taxRate: 10,
        items: [{ productId: product.id, quantity: 3, discountPct: 10 }, { description: 'Setup', quantity: 1, unitPrice: 50 }],
      });
      expect(r.status).toBe(201);
      quote = r.body;
      // subtotal 350, discount 30, net 320, tax 32, total 352
      expect([quote.subtotal, quote.discountTotal, quote.taxTotal, quote.total].map(Number)).toEqual([350, 30, 32, 352]);
      expect(quote.number).toMatch(/^Q-\d{4}-0001$/);
    });

    it('rejects client-supplied totals and unknown products', async () => {
      expect((await api.post('/api/v1/quotes', at, { name: 'Q', total: 1, items: [{ description: 'a', quantity: 1, unitPrice: 1 }] })).status).toBe(400);
      expect((await api.post('/api/v1/quotes', at, { name: 'Q', items: [{ productId: uuid0, quantity: 1 }] })).status).toBe(400);
    });

    it('hides quotes from other tenants', async () => {
      expect((await api.get(`/api/v1/quotes/${quote.id}`, ot)).status).toBe(404);
    });

    it('renders an escaped HTML proposal', async () => {
      const r = await api.get(`/api/v1/quotes/${quote.id}/proposal`, at);
      expect(r.body.html).toContain('352.00');
      expect(r.body.html).not.toContain('<script');
    });

    it('locks a quote once it is sent', async () => {
      expect((await api.post(`/api/v1/quotes/${quote.id}/send`, at)).body.status).toBe('sent');
      expect((await api.patch(`/api/v1/quotes/${quote.id}`, at, { name: 'z' })).status).toBe(409);
    });

    it('accepting creates exactly one order and closes the deal as won', async () => {
      const first = await api.post(`/api/v1/quotes/${quote.id}/accept`, at);
      expect(first.status).toBe(201);
      expect(first.body.order.number).toMatch(/^SO-/);
      expect(first.body.quote.status).toBe('accepted');
      const again = await api.post(`/api/v1/quotes/${quote.id}/accept`, at);
      expect(again.status).toBe(201);
      expect((await api.get('/api/v1/orders', at)).body).toHaveLength(1);
      expect((await api.get(`/api/v1/opportunities/${opp.id}`, at)).body.stage).toBe('Closed Won');
    });

    it('builds a quote from an opportunity', async () => {
      const r = await api.post(`/api/v1/quotes/from-opportunity/${opp.id}`, at);
      expect(r.status).toBe(201);
      expect(Number(r.body.total)).toBe(5000);
    });
  });
});
