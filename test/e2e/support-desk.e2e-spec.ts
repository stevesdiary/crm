import { bootApp, TestApp } from './support/app';
import { Api, makeApi } from './support/http';
import { createWorld, nextIp, World } from './support/world';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('Ticketing, SLAs, knowledge base and customer portal', () => {
  let t: TestApp;
  let api: Api;
  let w: World;
  let at: string;
  let ot: string;
  let contact: any;
  let ticket: any;

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
    at = w.admin.token;
    ot = w.outsider.token;
    contact = (await api.post('/api/v1/contacts', at, { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' })).body;
  });
  afterAll(() => t.close());

  describe('agent ticketing', () => {
    it('creates a ticket with an SLA clock and no portal token in the response', async () => {
      const r = await api.post('/api/v1/tickets', at, { subject: 'Printer on fire', priority: 'urgent', contactId: contact.id });
      expect(r.status).toBe(201);
      expect(r.body.sla.state).toBe('ok');
      expect(r.body).not.toHaveProperty('portalToken');
      ticket = r.body;
    });

    it('rejects invalid priorities and hides tickets from other tenants', async () => {
      expect((await api.post('/api/v1/tickets', at, { subject: 'x', priority: 'cosmic' })).status).toBe(400);
      expect((await api.get(`/api/v1/tickets/${ticket.id}`, ot)).status).toBe(404);
    });

    it('records first response on the first public agent reply, not on internal notes', async () => {
      expect((await api.post(`/api/v1/tickets/${ticket.id}/comments`, at, { body: 'On it' })).status).toBe(201);
      expect((await api.post(`/api/v1/tickets/${ticket.id}/comments`, at, { body: 'internal note', isInternal: true })).status).toBe(201);
      const r = await api.get(`/api/v1/tickets/${ticket.id}`, at);
      expect(r.body.firstRespondedAt).toBeTruthy();
      expect(r.body.sla.firstResponse).toBe('met');
      expect(r.body.comments).toHaveLength(2);
    });

    it('resolves a ticket within SLA and summarises SLA health', async () => {
      const r = await api.patch(`/api/v1/tickets/${ticket.id}`, at, { status: 'resolved' });
      expect(r.body.resolvedAt).toBeTruthy();
      expect(r.body.sla.resolution).toBe('met');
      expect((await api.get('/api/v1/tickets/sla/summary', at)).status).toBe(200);
    });
  });

  describe('knowledge base and public portal', () => {
    let reference: string;

    it('publishes an article that is visible only on its own tenant\'s public site', async () => {
      const a = await api.post('/api/v1/kb/articles', at, { title: 'Reset password', body: 'Click forgot password.', published: true });
      expect(a.status).toBe(201);
      expect(a.body.slug).toBe('reset-password');
      const list = await api.get(`/api/v1/public/${w.acme.domain}/kb`);
      expect(list.body.articles).toHaveLength(1);
      const one = await api.get(`/api/v1/public/${w.acme.domain}/kb/reset-password`);
      expect(one.body.body).toBeTruthy();
      expect(one.body.id).toBeUndefined();
      expect((await api.get(`/api/v1/public/${w.other.domain}/kb/reset-password`)).status).toBe(404);
    });

    it('lets a customer open a ticket and follow it by an unguessable reference', async () => {
      const r = await api.post(`/api/v1/public/${w.acme.domain}/tickets`, null, { subject: 'Help', description: 'broken', email: 'ada@example.com' });
      expect(r.status).toBe(201);
      expect(r.body.reference).toMatch(/^[a-f0-9]{64}$/);
      reference = r.body.reference;
      const view = await api.get(`/api/v1/public/portal/tickets/${reference}`);
      expect(view.body.subject).toBe('Help');
      expect(view.body.id).toBeUndefined();
      expect(view.body.tenantId).toBeUndefined();
      expect((await api.get(`/api/v1/public/portal/tickets/${'a'.repeat(64)}`)).status).toBe(404);
      expect((await api.post(`/api/v1/public/portal/tickets/${reference}/replies`, null, { body: 'any news?' })).status).toBe(201);
    });

    it('silently drops honeypot (bot) submissions', async () => {
      const r = await api.post(`/api/v1/public/${w.acme.domain}/tickets`, null, { subject: 'bot', description: 'spam', email: 'b@x.com', website: 'http://spam' });
      expect(r.status).toBe(201);
      expect(r.body.reference).toBeNull();
    });
  });
});
