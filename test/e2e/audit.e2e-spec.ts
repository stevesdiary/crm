import { bootApp, TestApp } from './support/app';
import { Api, makeApi } from './support/http';
import { createWorld, nextIp, World } from './support/world';
import { csvCell, scrub } from '../../src/audit/audit.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('Audit trail', () => {
  let t: TestApp;
  let api: Api;
  let w: World;

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
  });
  afterAll(() => t.close());

  const logs = async (token: string, qs = '') => (await api.get(`/api/v1/audit/logs${qs}`, token)).body;

  it('records successful and failed sign-ins with the client IP', async () => {
    await api.post('/auth/login', null, { email: 'admin@acme.test', password: 'wrong-password', tenantId: w.acme.domain });
    const r = await logs(w.admin.token);
    const actions = r.items.map((i: any) => i.action);
    expect(actions).toContain('auth.login');
    expect(actions).toContain('auth.login_failed');
    const failed = r.items.find((i: any) => i.action === 'auth.login_failed');
    expect(failed.actorEmail).toBe('admin@acme.test');
    expect(failed.ip).toBeTruthy();
  });

  it('records administrative changes with who did them', async () => {
    const users = (await api.get('/api/v1/roles/users/all', w.admin.token)).body;
    const viewer = users.find((u: any) => u.email === 'viewer@acme.test');
    await api.patch(`/api/v1/roles/users/${viewer.id}/role`, w.admin.token, { role: 'sales' });
    await api.patch(`/api/v1/roles/users/${viewer.id}/status`, w.admin.token, { status: 'active' });
    const r = await logs(w.admin.token, '?action=user.');
    expect(r.items.map((i: any) => i.action).sort()).toEqual(['user.role_changed', 'user.status_changed']);
    expect(r.items[0].actorEmail).toBe('admin@acme.test');
    expect(r.items.find((i: any) => i.action === 'user.role_changed').metadata).toEqual({ role: 'sales' });
  });

  it('never stores credentials from the action it records', async () => {
    const marker = 'AUDIT-SECRET-MARKER';
    await api.post('/api/v1/integrations', w.admin.token, { provider: 'slack', credentials: { webhookUrl: `https://hooks.slack.com/services/T/B/${marker}` } });
    const r = await logs(w.admin.token, '?action=integration.');
    expect(r.items).toHaveLength(1);
    expect(JSON.stringify(r.items)).not.toContain(marker);
    expect(scrub({ password: 'x', nested: { apiKey: 'y', ok: 1 } })).toEqual({ password: '[redacted]', nested: { apiKey: '[redacted]', ok: 1 } });
  });

  it('filters and paginates', async () => {
    const page1 = await logs(w.admin.token, '?pageSize=2&page=1');
    expect(page1.items).toHaveLength(2);
    expect(page1.total).toBeGreaterThan(2);
    const page2 = await logs(w.admin.token, '?pageSize=2&page=2');
    expect(page2.items[0].id).not.toBe(page1.items[0].id);
    expect((await logs(w.admin.token, '?actor=ADMIN@acme')).total).toBeGreaterThan(0);
    expect((await logs(w.admin.token, '?actor=nobody-here')).total).toBe(0);
    expect((await api.get('/api/v1/audit/logs?pageSize=1000', w.admin.token)).status).toBe(400);
    expect((await api.get('/api/v1/audit/actions', w.admin.token)).body).toContain('auth.login');
  });

  it('is admin-only and tenant-scoped', async () => {
    expect((await api.get('/api/v1/audit/logs', w.viewer.token)).status).toBe(403);
    expect((await api.get('/api/v1/audit/logs')).status).toBe(401);
    const theirs = await logs(w.outsider.token);
    expect(theirs.items.every((i: any) => i.tenantId === w.other.id)).toBe(true);
    expect(JSON.stringify(theirs)).not.toContain('viewer@acme.test');
  });

  it('exports CSV that spreadsheets cannot execute, and audits the export', async () => {
    await api.post('/auth/login', null, { email: '=HYPERLINK("http://evil")', password: 'x', tenantId: w.acme.domain });
    const r = await api.get('/api/v1/audit/export', w.admin.token);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    expect(r.text.split('\n')[0]).toContain('"time","action"');
    expect(r.text).toContain(`"'=HYPERLINK`);
    expect(r.text).not.toMatch(/(^|,)"=HYPERLINK/m);
    expect((await logs(w.admin.token, '?action=audit.exported')).total).toBe(1);
    expect(csvCell('+1+1')).toBe(`"'+1+1"`);
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
  });

  it('GET /auth/tenants no longer exposes every workspace', async () => {
    expect((await api.get('/auth/tenants')).status).toBe(404);
  });
});
