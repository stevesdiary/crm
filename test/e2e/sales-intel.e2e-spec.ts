import { bootApp, TestApp } from './support/app';
import { Api, makeApi, uuid0 } from './support/http';
import { createWorld, nextIp, World } from './support/world';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('Lead scoring, smart lists and omni-channel timeline', () => {
  let t: TestApp;
  let api: Api;
  let w: World;
  let at: string;
  let contact: any;
  let lead: any;

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
    at = w.admin.token;
    contact = (await api.post('/api/v1/contacts', at, { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com', phone: '+15550001', company: 'Analytical' })).body;
    lead = (await api.post('/api/v1/leads', at, {
      firstName: 'Linus', lastName: 'T', email: 'l@x.com', phone: '+15550002',
      company: 'Kernel', jobTitle: 'Chief Architect', leadSource: 'referral',
    })).body;
  });
  afterAll(() => t.close());

  describe('lead scoring', () => {
    it('recalculates scores for the tenant', async () => {
      const r = await api.post('/api/v1/lead-scoring/recalculate', at);
      expect(r.body.updated).toBeGreaterThanOrEqual(1);
    });

    it('explains a score with its contributing factors', async () => {
      const r = await api.post(`/api/v1/lead-scoring/leads/${lead.id}`, at);
      expect(r.body.score).toBe(70);
      expect(r.body.scoreFactors.length).toBeGreaterThanOrEqual(5);
    });
  });

  describe('smart lists', () => {
    it('evaluates filters into a result set', async () => {
      const created = await api.post('/api/v1/smart-lists', at, {
        name: 'Hot', entityType: 'lead',
        filters: [{ field: 'score', op: 'gte', value: 50 }, { field: 'company', op: 'contains', value: 'kern' }],
      });
      expect(created.status).toBe(201);
      const results = await api.get(`/api/v1/smart-lists/${created.body.id}/results`, at);
      expect(results.body.count).toBe(1);
    });

    it('only allows whitelisted fields (no filtering on password etc.)', async () => {
      const r = await api.post('/api/v1/smart-lists', at, { name: 'bad', entityType: 'lead', filters: [{ field: 'password', op: 'eq', value: 'x' }] });
      expect(r.status).toBe(400);
    });
  });

  describe('interactions', () => {
    it('logs a call against a contact', async () => {
      const r = await api.post('/api/v1/interactions', at, { channel: 'call', contactId: contact.id, outcome: 'connected', durationSec: 120, subject: 'Intro' });
      expect(r.status).toBe(201);
    });

    it('requires a target and rejects records from other tenants', async () => {
      expect((await api.post('/api/v1/interactions', at, { channel: 'email' })).status).toBe(400);
      expect((await api.post('/api/v1/interactions', at, { channel: 'email', contactId: uuid0 })).status).toBe(400);
    });

    it('shows the timeline and channel statistics', async () => {
      const tl = await api.get(`/api/v1/interactions/timeline/contact/${contact.id}`, at);
      expect(tl.body.length).toBeGreaterThanOrEqual(1);
      const stats = await api.get('/api/v1/interactions/stats', at);
      expect(stats.body.channels.call.total).toBe(1);
      expect(stats.body.calls.avgDurationSec).toBe(120);
    });
  });
});
