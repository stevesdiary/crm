import * as OTPAuth from 'otpauth';
import { bootApp, TestApp } from './support/app';
import { Api, makeApi } from './support/http';
import { createWorld, nextIp, Session, World } from './support/world';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('Account security: password change and two-factor sign-in', () => {
  let t: TestApp;
  let api: Api;
  let w: World;

  // Authenticator stand-in: a code for the 30s step `offset` steps from now
  const codeFor = (secret: string, offset = 0) =>
    new OTPAuth.TOTP({ algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) }).generate({ timestamp: Date.now() + offset * 30_000 });

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
  });
  afterAll(() => t.close());

  describe('change password', () => {
    let fresh: string;
    const next = 'A-brand-new-passphrase-42';

    it('checks the current password and the new one\'s strength', async () => {
      const tok = w.viewer.token;
      expect((await api.post('/auth/security/change-password', tok, { currentPassword: 'nope', newPassword: next })).status).toBe(403);
      expect((await api.post('/auth/security/change-password', tok, { currentPassword: w.password, newPassword: 'short' })).status).toBe(400);
      expect((await api.post('/auth/security/change-password', tok, { currentPassword: w.password, newPassword: w.password })).status).toBe(400);
    });

    it('signs out older sessions, keeps this one, and switches the login', async () => {
      await new Promise((r) => setTimeout(r, 1100)); // JWT issue times have 1s resolution
      const r = await api.post('/auth/security/change-password', w.viewer.token, { currentPassword: w.password, newPassword: next });
      expect(r.status).toBe(201);
      fresh = r.body.access_token;
      expect(JSON.stringify(r.body)).not.toMatch(/password"|\$argon2/);
      expect((await api.get('/auth/me', fresh)).status).toBe(200);
      expect((await api.get('/auth/me', w.viewer.token)).status).toBe(401);
      expect((await api.post('/auth/login', null, { email: 'viewer@acme.test', password: w.password, tenantId: w.acme.domain })).status).toBe(401);
      expect((await api.post('/auth/login', null, { email: 'viewer@acme.test', password: next, tenantId: w.acme.domain })).status).toBe(201);
    });

    it('is audited', async () => {
      const r = await api.get('/api/v1/audit/logs?action=auth.password_changed', w.admin.token);
      expect(r.body.total).toBe(1);
    });
  });

  describe('two-factor authentication', () => {
    let secret: string;
    let recovery: string[];
    let sess: Session;
    let twoFa: Api; // separate client IP: the login limiter is 10/min and this suite signs in a lot
    const login = (u = 'admin@acme.test') => twoFa.post('/auth/login', null, { email: u, password: w.password, tenantId: w.acme.domain });


    const resetFailures = async () => {
      const user = await t.prisma.user.findFirst({ where: { email: 'admin@acme.test', tenantId: w.acme.id } });
      const { createClient } = await import('redis');
      const rc = createClient({ url: process.env.REDIS_URL });
      await rc.connect();
      await rc.del(`2fa:fail:${user!.id}`);
      await rc.quit();
    };

    beforeAll(() => {
      sess = w.admin;
      twoFa = makeApi(t.url, nextIp());
    });

    it('starts off, then setup returns a secret and QR link without turning anything on', async () => {
      expect((await api.get('/auth/security', sess.token)).body.totpEnabled).toBe(false);
      const r = await api.post('/auth/2fa/setup', sess.token);
      expect(r.status).toBe(201);
      secret = r.body.secret;
      expect(r.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
      expect((await login()).body.access_token).toBeTruthy(); // still password-only
    });

    it('enabling needs a valid code and returns recovery codes once', async () => {
      expect((await api.post('/auth/2fa/enable', sess.token, { code: '000000' })).status).toBe(400);
      const r = await api.post('/auth/2fa/enable', sess.token, { code: codeFor(secret) });
      expect(r.status).toBe(201);
      recovery = r.body.recoveryCodes;
      expect(recovery).toHaveLength(10);
      expect(new Set(recovery).size).toBe(10);
      expect((await api.get('/auth/security', sess.token)).body).toMatchObject({ totpEnabled: true, recoveryCodesLeft: 10 });
    });

    it('keeps secrets encrypted at rest and out of every response', async () => {
      const row = await t.prisma.user.findFirst({ where: { email: 'admin@acme.test', tenantId: w.acme.id } });
      expect(row!.totpSecret).toMatch(/^v1\./);
      expect(row!.totpSecret).not.toContain(secret);
      expect(JSON.stringify(row!.recoveryCodes)).not.toContain(recovery[0]);
      const me = JSON.stringify((await api.get('/auth/me', sess.token)).body);
      expect(me).not.toMatch(/totpSecret|recoveryCodes/);
    });

    it('password alone no longer signs in; the challenge token is not a session', async () => {
      const r = await login();
      expect(r.status).toBe(201);
      expect(r.body.requiresTwoFactor).toBe(true);
      expect(r.body.access_token).toBeUndefined();
      expect((await api.get('/auth/me', r.body.challengeToken)).status).toBe(401);
      expect((await api.get('/api/v1/contacts', r.body.challengeToken)).status).toBe(401);
    });

    it('completes sign-in with an authenticator code, once per code', async () => {
      const ch = (await login()).body.challengeToken;
      expect((await twoFa.post('/auth/2fa/login', null, { challengeToken: ch, code: '123456' })).status).toBe(401);
      const code = codeFor(secret, 1); // the next 30s step: different from the one used to enable
      const ok = await twoFa.post('/auth/2fa/login', null, { challengeToken: ch, code });
      expect(ok.status).toBe(201);
      expect((await api.get('/auth/me', ok.body.access_token)).status).toBe(200);
      expect(JSON.stringify(ok.body)).not.toMatch(/totpSecret|recoveryCodes|\$argon2/);
      const ch2 = (await login()).body.challengeToken;
      expect((await twoFa.post('/auth/2fa/login', null, { challengeToken: ch2, code })).status).toBe(401); // replay
    });

    it('rejects a forged or expired challenge', async () => {
      expect((await twoFa.post('/auth/2fa/login', null, { challengeToken: 'x'.repeat(40), code: codeFor(secret, -1) })).status).toBe(401);
    });

    it('accepts each recovery code exactly once', async () => {
      const ch = (await login()).body.challengeToken;
      expect((await twoFa.post('/auth/2fa/login', null, { challengeToken: ch, code: recovery[3] })).status).toBe(201);
      expect((await twoFa.post('/auth/2fa/login', null, { challengeToken: ch, code: recovery[3] })).status).toBe(401);
      expect((await api.get('/auth/security', sess.token)).body.recoveryCodesLeft).toBe(9);
    });

    it('locks out after five wrong codes, even for a correct one', async () => {
      await resetFailures(); // earlier tests left a failed attempt on this account
      // own client IP so the per-IP rate limiter can't be what produces the 429s
      const other = makeApi(t.url, nextIp());
      const ch = (await other.post('/auth/login', null, { email: 'admin@acme.test', password: w.password, tenantId: w.acme.domain })).body.challengeToken;
      const statuses: number[] = [];
      for (let i = 0; i < 7; i++) statuses.push((await other.post('/auth/2fa/login', null, { challengeToken: ch, code: String(100000 + i) })).status);
      expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429]);
      expect((await other.post('/auth/2fa/login', null, { challengeToken: ch, code: recovery[0] })).status).toBe(429);
    });

    it('turning it off needs the password and a code, and is audited', async () => {
      await resetFailures();

      expect((await api.post('/auth/2fa/disable', sess.token, { password: 'wrong', code: recovery[1] })).status).toBe(403);
      const off = await api.post('/auth/2fa/disable', sess.token, { password: w.password, code: recovery[1] });
      expect(off.status).toBe(201);
      expect((await api.get('/auth/security', sess.token)).body.totpEnabled).toBe(false);
      const again = makeApi(t.url, nextIp());
      expect((await again.post('/auth/login', null, { email: 'admin@acme.test', password: w.password, tenantId: w.acme.domain })).body.access_token).toBeTruthy();
      const audit = await api.get('/api/v1/audit/logs?action=auth.2fa', sess.token);
      expect(audit.body.items.map((i: any) => i.action).sort()).toEqual(['auth.2fa_disabled', 'auth.2fa_enabled']);
    });

    it('requires a signed-in user for every management route', async () => {
      for (const p of ['/auth/security', '/auth/2fa/setup', '/auth/2fa/enable', '/auth/2fa/disable', '/auth/security/change-password']) {
        const r = p === '/auth/security' ? await api.get(p) : await api.post(p, null, {});
        expect(r.status).toBe(401);
      }
    });
  });
});
