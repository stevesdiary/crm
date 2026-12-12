import { bootApp, TestApp } from './support/app';
import { Api, makeApi } from './support/http';
import { createWorld, nextIp, World } from './support/world';

describe('Roles, permissions and user administration', () => {
  let t: TestApp;
  let api: Api;
  let w: World;

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
  });
  afterAll(() => t.close());

  describe('built-in viewer role', () => {
    it('reports effective permissions', async () => {
      const r = await api.get('/api/v1/roles/me', w.viewer.token);
      expect(r.body.role).toBe('viewer');
      expect(r.body.permissions).toContain('quotes:read');
      expect(r.body.permissions).not.toContain('quotes:write');
    });

    it('can read but not write', async () => {
      expect((await api.get('/api/v1/quotes', w.viewer.token)).status).toBe(200);
      const create = await api.post('/api/v1/quotes', w.viewer.token, { name: 'x', items: [{ description: 'a', quantity: 1, unitPrice: 1 }] });
      expect(create.status).toBe(403);
    });

    it('cannot use admin-only endpoints', async () => {
      const r = await api.delete('/api/v1/leads/00000000-0000-4000-8000-000000000000', w.viewer.token);
      expect(r.status).toBe(403);
    });
  });

  describe('custom roles', () => {
    let viewerUserId: string;
    let supportLead: string;

    it('rejects unknown permissions', async () => {
      const r = await api.put('/api/v1/roles/support-lead', w.admin.token, { description: 'x', permissions: ['tickets:read', 'bogus:thing'] });
      expect(r.status).toBe(400);
    });

    it('keeps the built-in admin role immutable', async () => {
      const r = await api.put('/api/v1/roles/admin', w.admin.token, { permissions: ['tickets:read'] });
      expect(r.status).toBe(403);
    });

    it('creates a role and assigns it to a user', async () => {
      const created = await api.put('/api/v1/roles/support-lead', w.admin.token, {
        description: 'Leads support',
        permissions: ['tickets:read', 'tickets:write', 'users:write', 'roles:read'],
      });
      expect(created.status).toBe(200);
      const users = await api.get('/api/v1/roles/users/all', w.admin.token);
      viewerUserId = users.body.find((u: { email: string }) => u.email === 'viewer@acme.test').id;
      const assigned = await api.patch(`/api/v1/roles/users/${viewerUserId}/role`, w.admin.token, { role: 'support-lead' });
      expect(assigned.body.role).toBe('support-lead');
      supportLead = (await w.login('viewer@acme.test', w.acme.domain)).token;
    });

    it('grants exactly the permissions it lists', async () => {
      expect((await api.post('/api/v1/tickets', supportLead, { subject: 'as support lead' })).status).toBe(201);
      const quote = await api.post('/api/v1/quotes', supportLead, { name: 'x', items: [{ description: 'a', quantity: 1, unitPrice: 1 }] });
      expect(quote.status).toBe(403);
    });

    it('stops privilege escalation through users:write', async () => {
      const demote = await api.patch(`/api/v1/roles/users/${w.admin.user.id}/role`, supportLead, { role: 'viewer' });
      expect(demote.status).toBe(403);
      const selfPromote = await api.patch(`/api/v1/roles/users/${viewerUserId}/role`, supportLead, { role: 'admin' });
      expect(selfPromote.status).toBe(403);
    });

    it('protects the last admin', async () => {
      const r = await api.patch(`/api/v1/roles/users/${w.admin.user.id}/role`, w.admin.token, { role: 'viewer' });
      expect(r.status).toBe(409);
    });

    it('disabling a user blocks existing tokens and new logins', async () => {
      const off = await api.patch(`/api/v1/roles/users/${viewerUserId}/status`, w.admin.token, { status: 'disabled' });
      expect(off.body.status).toBe('disabled');
      expect((await api.get('/auth/me', supportLead)).status).toBe(401);
      const login = await api.post('/auth/login', null, { email: 'viewer@acme.test', password: w.password, tenantId: w.acme.domain });
      expect(login.status).toBe(401);
    });
  });
});
