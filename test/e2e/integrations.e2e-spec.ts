import { bootApp, TestApp } from './support/app';
import { Api, makeApi } from './support/http';
import { createWorld, nextIp, World } from './support/world';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('Integrations: catalog, credential protection and SSRF guard', () => {
  let t: TestApp;
  let api: Api;
  let w: World;
  let at: string;
  const marker = 'E2E-WEBHOOK-MARKER';

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
    at = w.admin.token;
  });
  afterAll(() => t.close());

  it('lists the provider catalog and flags which are live', async () => {
    const r = await api.get('/api/v1/integrations/catalog', at);
    expect(r.body.some((p: any) => p.provider === 'slack' && p.live)).toBe(true);
  });

  describe('webhook URL validation (SSRF)', () => {
    it.each([
      ['cloud metadata host', 'https://169.254.169.254/latest'],
      ['plain http', 'http://hooks.slack.com/services/T/B/x'],
      ['look-alike host', 'https://hooks.slack.com.evil.com/services/T/B/x'],
      ['userinfo trick', 'https://hooks.slack.com@evil.com/x'],
    ])('rejects %s', async (_name, webhookUrl) => {
      const r = await api.post('/api/v1/integrations', at, { provider: 'slack', credentials: { webhookUrl } });
      expect(r.status).toBe(400);
    });
  });

  describe('credential handling', () => {
    it('only users with integration rights can connect', async () => {
      const r = await api.post('/api/v1/integrations', w.viewer.token, { provider: 'slack', credentials: { webhookUrl: `https://hooks.slack.com/services/T/B/${marker}` } });
      expect(r.status).toBe(403);
    });

    it('never echoes credentials, and stores them encrypted', async () => {
      const created = await api.post('/api/v1/integrations', at, { provider: 'slack', credentials: { webhookUrl: `https://hooks.slack.com/services/T/B/${marker}` } });
      expect(created.status).toBe(201);
      expect(created.body).not.toHaveProperty('credentials');
      expect(created.body.hasCredentials).toBe(true);

      const list = await api.get('/api/v1/integrations', at);
      expect(JSON.stringify(list.body)).not.toContain(marker);

      const row = await t.prisma.integration.findFirst({ where: { tenantId: w.acme.id, provider: 'slack' } });
      expect(row!.credentials).toMatch(/^v1\./);
      expect(row!.credentials).not.toContain(marker);
      expect(row!.credentials).not.toContain('slack.com');
    });

    it('stores credentials for not-yet-live providers but is honest that tests are unavailable', async () => {
      const qb = await api.post('/api/v1/integrations', at, { provider: 'quickbooks', credentials: { clientId: 'abc', clientSecret: 'def' } });
      expect(qb.status).toBe(201);
      expect(qb.body.live).toBe(false);
      const test = await api.post(`/api/v1/integrations/${qb.body.id}/test`, at);
      expect(test.body.success).toBe(false);
      expect(test.body.message).toMatch(/not available yet/);
      expect((await api.delete(`/api/v1/integrations/${qb.body.id}`, w.outsider.token)).status).toBe(404);
    });
  });
});
