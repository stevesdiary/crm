import { bootApp, TestApp } from './support/app';
import { Api, makeApi } from './support/http';
import { createWorld, nextIp, World } from './support/world';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('Field service: technicians, skill matching and scheduling', () => {
  let t: TestApp;
  let api: Api;
  let w: World;
  let at: string;
  let tess: any;
  let bob: any;
  let wo1: any;
  let wo2: any;
  const start = new Date(Date.now() + 864e5).toISOString();
  const end = new Date(Date.now() + 864e5 + 36e5).toISOString();

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
    at = w.admin.token;
  });
  afterAll(() => t.close());

  it('normalises technician skills (trim, lowercase, de-duplicate)', async () => {
    const r = await api.post('/api/v1/field-service/technicians', at, { name: 'Tess', skills: ['HVAC', ' plumbing ', 'hvac'] });
    expect(r.status).toBe(201);
    expect(r.body.skills).toHaveLength(2);
    tess = r.body;
    bob = (await api.post('/api/v1/field-service/technicians', at, { name: 'Bob', skills: ['electrical'] })).body;
  });

  it('creates numbered work orders', async () => {
    const r = await api.post('/api/v1/field-service/work-orders', at, { title: 'Fix AC', requiredSkills: ['hvac'] });
    expect(r.status).toBe(201);
    expect(r.body.number).toMatch(/^WO-\d{4}-0001$/);
    wo1 = r.body;
  });

  it('ranks technicians with the required skill first', async () => {
    const r = await api.get(`/api/v1/field-service/work-orders/${wo1.id}/matches?start=${start}&end=${end}`, at);
    expect(r.body[0].technician.name).toBe('Tess');
    expect(r.body[0].skillMatch).toBe(true);
    expect(r.body[1].missingSkills[0]).toBe('hvac');
  });

  it('refuses an unskilled technician, then schedules a skilled one', async () => {
    expect((await api.post(`/api/v1/field-service/work-orders/${wo1.id}/schedule`, at, { technicianId: bob.id, start, end })).status).toBe(400);
    const ok = await api.post(`/api/v1/field-service/work-orders/${wo1.id}/schedule`, at, { technicianId: tess.id, start, end });
    expect(ok.status).toBe(201);
    expect(ok.body.status).toBe('scheduled');
  });

  it('rejects overlapping bookings for the same technician', async () => {
    wo2 = (await api.post('/api/v1/field-service/work-orders', at, { title: 'Fix AC 2', requiredSkills: ['hvac'] })).body;
    expect((await api.post(`/api/v1/field-service/work-orders/${wo2.id}/schedule`, at, { technicianId: tess.id, start, end })).status).toBe(409);
  });

  it('auto-assign fails when the only skilled technician is busy, then succeeds later', async () => {
    expect((await api.post(`/api/v1/field-service/work-orders/${wo2.id}/auto-assign`, at, { start })).status).toBe(409);
    const later = await api.post(`/api/v1/field-service/work-orders/${wo2.id}/auto-assign`, at, { start: new Date(Date.now() + 3 * 864e5).toISOString() });
    expect(later.status).toBe(201);
    expect(later.body.technician.name).toBe('Tess');
  });

  it('walks a work order through start and completion', async () => {
    await api.post(`/api/v1/field-service/work-orders/${wo1.id}/start`, at);
    const done = await api.post(`/api/v1/field-service/work-orders/${wo1.id}/complete`, at, { notes: 'done' });
    expect(done.body.status).toBe('completed');
  });

  it('serves the scheduler board', async () => {
    const from = new Date().toISOString();
    const to = new Date(Date.now() + 7 * 864e5).toISOString();
    const r = await api.get(`/api/v1/field-service/scheduler?from=${from}&to=${to}`, at);
    expect(r.body.technicians).toHaveLength(2);
  });
});
