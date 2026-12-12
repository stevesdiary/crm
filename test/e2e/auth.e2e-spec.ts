import { bootApp, TestApp } from './support/app';
import { Api, makeApi, waitFor } from './support/http';
import { createWorld, nextIp, World } from './support/world';

describe('Authentication, SSO and sessions', () => {
  let t: TestApp;
  let api: Api;
  let w: World;

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
  });
  afterAll(() => t.close());

  describe('password login', () => {
    it('rejects a wrong password and an unknown user the same way', async () => {
      const bad = await api.post('/auth/login', null, { email: 'admin@acme.test', password: 'wrong', tenantId: w.acme.domain });
      const unknown = await api.post('/auth/login', null, { email: 'nobody@acme.test', password: 'x', tenantId: w.acme.domain });
      expect(bad.status).toBe(401);
      expect(unknown.status).toBe(401);
    });

    it('returns a token and the user, never the password hash', () => {
      expect(w.admin.token).toBeTruthy();
      expect(w.admin.user.email).toBe('admin@acme.test');
      expect(w.admin.user).not.toHaveProperty('password');
    });

    it('upgrades a legacy bcrypt hash to Argon2id after a successful login', async () => {
      const hash = await waitFor(async () => {
        const u = await t.prisma.user.findFirst({ where: { email: 'admin@acme.test', tenantId: w.acme.id } });
        return u?.password.startsWith('$argon2id') ? u.password : null;
      });
      expect(hash).toMatch(/^\$argon2id\$/);
    });

    it('still logs in with the new Argon2 hash', async () => {
      const r = await api.post('/auth/login', null, { email: 'admin@acme.test', password: w.password, tenantId: w.acme.domain });
      expect(r.status).toBe(201);
      expect(r.body.access_token).toBeTruthy();
    });

    it('rate limits repeated login attempts per client', async () => {
      const attacker = makeApi(t.url, nextIp());
      const statuses: number[] = [];
      for (let i = 0; i < 12; i++) {
        const r = await attacker.post('/auth/login', null, { email: 'admin@acme.test', password: 'guess', tenantId: w.acme.domain });
        statuses.push(r.status);
      }
      expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
      expect(statuses.slice(10)).toContain(429);
    });
  });

  describe('session', () => {
    it('GET /auth/me returns the current user without secrets', async () => {
      const r = await api.get('/auth/me', w.admin.token);
      expect(r.status).toBe(200);
      expect(r.body.email).toBe('admin@acme.test');
      expect(r.body).not.toHaveProperty('password');
    });

    it('protected routes require a token', async () => {
      expect((await api.get('/api/v1/contacts')).status).toBe(401);
      expect((await api.get('/api/v1/contacts', 'not-a-jwt')).status).toBe(401);
    });
  });

  describe('Google / Microsoft sign-in', () => {
    it('advertises which providers are enabled', async () => {
      const r = await api.get('/auth/oauth/config');
      expect(r.body.google).toMatchObject({ enabled: true });
      expect(r.body.google.clientId).toBeTruthy();
      expect(r.body.microsoft.enabled).toBe(true);
    });

    it.each(['google', 'microsoft'])('rejects a forged %s ID token', async (provider) => {
      const r = await api.post(`/auth/oauth/${provider}`, null, { idToken: 'x'.repeat(40), tenantDomain: w.acme.domain });
      expect(r.status).toBe(401);
    });

    it('rejects unknown providers and malformed requests', async () => {
      expect((await api.post('/auth/oauth/github', null, { idToken: 'x'.repeat(40), tenantDomain: w.acme.domain })).status).toBe(400);
      expect((await api.post('/auth/oauth/google', null, { idToken: 'short', tenantDomain: w.acme.domain })).status).toBe(400);
    });

    it('lets only admins edit the SSO allow-list, and normalises domains', async () => {
      const denied = await api.patch('/auth/sso/settings', w.viewer.token, { allowedDomains: ['acme.test'] });
      expect(denied.status).toBe(403);
      const ok = await api.patch('/auth/sso/settings', w.admin.token, { allowedDomains: ['Acme.test'] });
      expect(ok.status).toBe(200);
      expect(ok.body.allowedDomains[0]).toBe('acme.test');
    });
  });
});
