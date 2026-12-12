import { bootApp, TestApp } from './support/app';
import { Api, makeApi, uuid0 } from './support/http';
import { createWorld, nextIp, World } from './support/world';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('Leads CRUD, tenant isolation and input handling', () => {
  let t: TestApp;
  let api: Api;
  let w: World;
  let lead: any;

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
  });
  afterAll(() => t.close());

  it('creates, lists, reads and updates a lead', async () => {
    const created = await api.post('/api/v1/leads', w.admin.token, { firstName: 'Grace', lastName: 'Hopper', email: 'grace@navy.test' });
    expect(created.status).toBe(201);
    lead = created.body;
    expect((await api.get('/api/v1/leads', w.admin.token)).body.map((l: any) => l.id)).toContain(lead.id);
    expect((await api.get(`/api/v1/leads/${lead.id}`, w.admin.token)).body.email).toBe('grace@navy.test');
    const upd = await api.patch(`/api/v1/leads/${lead.id}`, w.admin.token, { status: 'qualified' });
    expect(upd.status).toBe(200);
    expect(upd.body.status).toBe('qualified');
  });

  it('keeps leads private to their tenant', async () => {
    expect((await api.get('/api/v1/leads', w.outsider.token)).body).toHaveLength(0);
    expect((await api.get(`/api/v1/leads/${lead.id}`, w.outsider.token)).body?.id).toBeUndefined();
    const hijack = await api.patch(`/api/v1/leads/${lead.id}`, w.outsider.token, { status: 'lost' });
    expect(hijack.body?.id).toBeUndefined();
    expect((await api.get(`/api/v1/leads/${lead.id}`, w.admin.token)).body.status).toBe('qualified');
  });

  it('rejects unknown fields such as a client-supplied tenantId', async () => {
    const r = await api.post('/api/v1/leads', w.admin.token, { firstName: 'X', lastName: 'Y', email: 'x@y.test', tenantId: 'someone-else' });
    expect(r.status).toBe(400);
  });

  it('accepts ordinary text containing SQL-looking words and punctuation', async () => {
    const r = await api.post('/api/v1/leads', w.admin.token, {
      firstName: "Zoe; Please update", lastName: "O'Neil", email: 'zoe@example.test', company: 'Select & Create -- Ltd',
    });
    expect(r.status).toBe(201);
    expect(r.body.company).toBe('Select & Create -- Ltd');
  });

  it('rejects script payloads before they are stored', async () => {
    const r = await api.post('/api/v1/leads', w.admin.token, { firstName: '<script>alert(1)</script>', lastName: 'Y', email: 'bad@y.test' });
    expect(r.status).toBe(400);
  });

  it('only admins can delete', async () => {
    expect((await api.delete(`/api/v1/leads/${lead.id}`, w.viewer.token)).status).toBe(403);
    expect((await api.delete(`/api/v1/leads/${uuid0}`, w.outsider.token)).status).not.toBe(500);
    expect((await api.delete(`/api/v1/leads/${lead.id}`, w.admin.token)).status).toBe(200);
    expect((await api.get(`/api/v1/leads/${lead.id}`, w.admin.token)).body?.id).toBeUndefined();
  });
});
