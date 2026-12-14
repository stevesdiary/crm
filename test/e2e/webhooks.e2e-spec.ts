import { createHmac } from 'node:crypto';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { bootApp, TestApp } from './support/app';
import { Api, makeApi, waitFor } from './support/http';
import { createWorld, nextIp, World } from './support/world';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Received { headers: http.IncomingHttpHeaders; body: string; json: any }

describe('Outbound webhooks', () => {
  let t: TestApp;
  let api: Api;
  let w: World;
  let at: string;
  let receiver: http.Server;
  let url: string;
  let received: Received[] = [];
  let respondWith = 200;

  const events = () => received.map((r) => r.json.event);

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
    at = w.admin.token;
    receiver = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        received.push({ headers: req.headers, body, json: JSON.parse(body || '{}') });
        res.statusCode = respondWith;
        res.end('ok');
      });
    });
    await new Promise<void>((r) => receiver.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/hook`;
  });
  afterAll(async () => {
    await new Promise<void>((r) => receiver.close(() => r()));
    await t.close();
  });
  beforeEach(() => {
    received = [];
    respondWith = 200;
  });

  describe('configuration', () => {
    it('rejects viewers and anonymous callers', async () => {
      expect((await api.get('/api/v1/webhooks', w.viewer.token)).status).toBe(403);
      expect((await api.post('/api/v1/webhooks', w.viewer.token, { name: 'x', url, events: ['*'] })).status).toBe(403);
      expect((await api.get('/api/v1/webhooks')).status).toBe(401);
    });

    it('lists the events you can subscribe to', async () => {
      const r = await api.get('/api/v1/webhooks/events', at);
      expect(r.body.map((e: any) => e.event)).toEqual(expect.arrayContaining(['*', 'contact.created', 'lead.created', 'quote.accepted']));
    });

    it('blocks internal and unsafe addresses (SSRF)', async () => {
      process.env.WEBHOOKS_ALLOW_PRIVATE_NETWORKS = 'false';
      try {
        for (const bad of ['http://93.184.216.34/h', 'https://127.0.0.1/h', 'https://169.254.169.254/latest', 'https://localhost/h', 'https://[::1]/h', 'https://2130706433/h', 'https://u:p@93.184.216.34/h', 'https://10.1.1.1/h']) {
          const r = await api.post('/api/v1/webhooks', at, { name: 'bad', url: bad, events: ['*'] });
          expect(r.status).toBe(400);
        }
        expect((await api.get('/api/v1/webhooks', at)).body).toHaveLength(0);
      } finally {
        process.env.WEBHOOKS_ALLOW_PRIVATE_NETWORKS = 'true';
      }
    });

    it('validates events and names', async () => {
      expect((await api.post('/api/v1/webhooks', at, { name: 'x', url, events: [] })).status).toBe(400);
      expect((await api.post('/api/v1/webhooks', at, { name: 'x', url, events: ['nope.event'] })).status).toBe(400);
      expect((await api.post('/api/v1/webhooks', at, { name: '', url, events: ['*'] })).status).toBe(400);
    });
  });

  describe('delivery', () => {
    let hook: any;
    let secret: string;

    it('shows the signing secret exactly once and stores it encrypted', async () => {
      const r = await api.post('/api/v1/webhooks', at, { name: 'CRM events', url, events: ['contact.created', 'ticket.created'] });
      expect(r.status).toBe(201);
      secret = r.body.secret;
      hook = r.body;
      expect(secret).toMatch(/^whsec_/);
      expect(JSON.stringify((await api.get('/api/v1/webhooks', at)).body)).not.toContain(secret);
      const row = await t.prisma.webhook.findUnique({ where: { id: hook.id } });
      expect(row!.secret).toMatch(/^v1\./);
      expect(row!.secret).not.toContain(secret);
    });

    it('sends a signed test delivery you can verify', async () => {
      const r = await api.post(`/api/v1/webhooks/${hook.id}/test`, at);
      expect(r.body).toMatchObject({ success: true, status: 200 });
      expect(received).toHaveLength(1);
      const got = received[0];
      expect(got.json.event).toBe('ping');
      expect(got.headers['x-crm-event']).toBe('ping');
      const expected = createHmac('sha256', secret).update(`${got.headers['x-crm-timestamp']}.${got.body}`).digest('hex');
      expect(got.headers['x-crm-signature']).toBe(`v1=${expected}`);
      expect(got.json.id).toBe(got.headers['x-crm-delivery']);
    });

    it('delivers subscribed events only, with the record data', async () => {
      await api.post('/api/v1/leads', at, { firstName: 'Not', lastName: 'Subscribed', email: 'n@x.test' });
      const c = await api.post('/api/v1/contacts', at, { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com', company: 'Analytical' });
      await waitFor(async () => received.length >= 1);
      await new Promise((r) => setTimeout(r, 150));
      expect(events()).toEqual(['contact.created']); // the lead event was not subscribed
      expect(received[0].json.data).toMatchObject({ id: c.body.id, firstName: 'Ada', company: 'Analytical' });
      expect(JSON.stringify(received[0].json)).not.toMatch(/tenantId|password/);
    });

    it('sends ticket events from the public portal as well', async () => {
      await api.post(`/api/v1/public/${w.acme.domain}/tickets`, null, { subject: 'Portal help', description: 'broken', email: 'c@x.test' });
      await waitFor(async () => events().includes('ticket.created'));
      expect(received.find((r) => r.json.event === 'ticket.created')!.json.data).toMatchObject({ subject: 'Portal help', channel: 'portal' });
    });

    it('never delivers one tenant\'s events to another tenant\'s webhooks', async () => {
      const theirs = await api.post('/api/v1/webhooks', w.outsider.token, { name: 'Other', url, events: ['*'] });
      expect(theirs.status).toBe(201);
      await api.post('/api/v1/contacts', at, { firstName: 'Only', lastName: 'Acme', email: 'only@acme.test' });
      await waitFor(async () => received.length >= 1);
      await new Promise((r) => setTimeout(r, 150));
      expect(received).toHaveLength(1); // acme's hook only; the outsider's '*' hook saw nothing
      expect((await api.get(`/api/v1/webhooks/${theirs.body.id}/deliveries`, w.outsider.token)).body).toHaveLength(0);
      expect((await api.get(`/api/v1/webhooks/${hook.id}/deliveries`, w.outsider.token)).status).toBe(404);
    });

    it('logs every delivery', async () => {
      const r = await api.get(`/api/v1/webhooks/${hook.id}/deliveries`, at);
      expect(r.body.length).toBeGreaterThanOrEqual(3);
      expect(r.body.every((d: any) => d.status === 'success' && d.responseStatus === 200)).toBe(true);
    });

    it('retries failures three times, records them and counts the failure', async () => {
      respondWith = 500;
      await api.post('/api/v1/contacts', at, { firstName: 'Retry', lastName: 'Me', email: 'r@x.test' });
      await waitFor(async () => received.length >= 3);
      await new Promise((r) => setTimeout(r, 200));
      expect(received).toHaveLength(3);
      const row = await waitFor(async () => {
        const x = await t.prisma.webhook.findUnique({ where: { id: hook.id } });
        return x!.failureCount >= 1 ? x : null;
      });
      expect(row.lastStatus).toBe('failed');
      const log = (await api.get(`/api/v1/webhooks/${hook.id}/deliveries`, at)).body.filter((d: any) => d.status === 'failed');
      expect(log).toHaveLength(3);
      expect(log[0].error).toMatch(/500/);
    });

    it('switches itself off after ten failed events and says so in the audit trail', async () => {
      await t.prisma.webhook.update({ where: { id: hook.id }, data: { failureCount: 9 } });
      respondWith = 500;
      await api.post('/api/v1/contacts', at, { firstName: 'Last', lastName: 'Straw', email: 'l@x.test' });
      await waitFor(async () => (await t.prisma.webhook.findUnique({ where: { id: hook.id } }))!.active === false);
      const audit = await api.get('/api/v1/audit/logs?action=webhook.auto_disabled', at);
      expect(audit.body.total).toBe(1);
      // events no longer reach a disabled webhook
      received = [];
      respondWith = 200;
      await api.post('/api/v1/contacts', at, { firstName: 'After', lastName: 'Disable', email: 'a@x.test' });
      await new Promise((r) => setTimeout(r, 300));
      expect(received).toHaveLength(0);
    });

    it('can be re-enabled, edited, re-keyed and deleted, all audited', async () => {
      const on = await api.patch(`/api/v1/webhooks/${hook.id}`, at, { active: true, events: ['*'] });
      expect(on.body).toMatchObject({ active: true, failureCount: 0, events: ['*'] });
      const rotated = await api.post(`/api/v1/webhooks/${hook.id}/rotate-secret`, at);
      expect(rotated.body.secret).toMatch(/^whsec_/);
      expect(rotated.body.secret).not.toBe(secret);
      received = [];
      await api.post(`/api/v1/webhooks/${hook.id}/test`, at);
      const got = received[0];
      const withNew = createHmac('sha256', rotated.body.secret).update(`${got.headers['x-crm-timestamp']}.${got.body}`).digest('hex');
      expect(got.headers['x-crm-signature']).toBe(`v1=${withNew}`);
      expect((await api.delete(`/api/v1/webhooks/${hook.id}`, at)).status).toBe(200);
      expect(await t.prisma.webhookDelivery.count({ where: { webhookId: hook.id } })).toBe(0);
      const actions = (await api.get('/api/v1/audit/logs?action=webhook.&pageSize=50', at)).body.items.map((i: any) => i.action);
      for (const a of ['webhook.created', 'webhook.updated', 'webhook.secret_rotated', 'webhook.deleted']) expect(actions).toContain(a);
    });
  });
});
