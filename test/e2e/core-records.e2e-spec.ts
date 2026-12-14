import { bootApp, TestApp } from './support/app';
import { Api, makeApi, uuid0 } from './support/http';
import { createWorld, nextIp, World } from './support/world';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('Core records: tenant isolation and permissions (contacts, leads, accounts, tasks, notifications, activities, analytics)', () => {
  let t: TestApp;
  let api: Api;
  let w: World;
  let at: string;
  let vt: string;
  let ot: string;

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
    at = w.admin.token;
    vt = w.viewer.token;
    ot = w.outsider.token;
  });
  afterAll(() => t.close());

  describe('contacts and leads', () => {
    let contact: any;
    let lead: any;

    it('viewers can read but not create, change or delete', async () => {
      contact = (await api.post('/api/v1/contacts', at, { firstName: 'Ada', lastName: 'L', email: 'ada@x.test' })).body;
      lead = (await api.post('/api/v1/leads', at, { firstName: 'Linus', lastName: 'T', email: 'l@x.test' })).body;
      expect((await api.get('/api/v1/contacts', vt)).status).toBe(200);
      expect((await api.get('/api/v1/leads', vt)).status).toBe(200);
      expect((await api.post('/api/v1/contacts', vt, { firstName: 'No', lastName: 'Way' })).status).toBe(403);
      expect((await api.patch(`/api/v1/contacts/${contact.id}`, vt, { company: 'Hacked' })).status).toBe(403);
      expect((await api.delete(`/api/v1/contacts/${contact.id}`, vt)).status).toBe(403);
      expect((await api.post('/api/v1/leads', vt, { firstName: 'No', lastName: 'Way' })).status).toBe(403);
      expect((await api.patch(`/api/v1/leads/${lead.id}`, vt, { status: 'lost' })).status).toBe(403);
      expect((await api.get(`/api/v1/contacts/${contact.id}`, vt)).body.company).toBeNull();
    });

    it('a record cannot be moved to another tenant, or have its id or other protected fields rewritten, by editing it', async () => {
      for (const body of [{ tenantId: w.other.id }, { id: uuid0 }, { createdAt: '2000-01-01T00:00:00Z' }, { anonymizedAt: '2000-01-01T00:00:00Z' }]) {
        expect((await api.patch(`/api/v1/contacts/${contact.id}`, at, body)).status).toBe(400);
      }
      for (const body of [{ tenantId: w.other.id }, { id: uuid0 }, { convertedAt: '2000-01-01T00:00:00Z' }, { scoreFactors: [] }]) {
        expect((await api.patch(`/api/v1/leads/${lead.id}`, at, body)).status).toBe(400);
      }
      expect((await api.get(`/api/v1/contacts/${contact.id}`, at)).body.id).toBe(contact.id);
      expect((await api.get('/api/v1/contacts', ot)).body).toHaveLength(0);
    });

    it('editing validates the values and answers 404 for records that are not yours', async () => {
      expect((await api.patch(`/api/v1/contacts/${contact.id}`, at, { email: 'not-an-email' })).status).toBe(400);
      expect((await api.patch(`/api/v1/contacts/${contact.id}`, at, { company: 'Analytical' })).body.company).toBe('Analytical');
      expect((await api.patch(`/api/v1/contacts/${contact.id}`, ot, { company: 'Mine now' })).status).toBe(404);
      expect((await api.delete(`/api/v1/contacts/${contact.id}`, ot)).status).toBe(404);
      expect((await api.patch(`/api/v1/leads/${lead.id}`, ot, { status: 'lost' })).status).toBe(404);
      expect((await api.patch(`/api/v1/contacts/${uuid0}`, at, { company: 'x' })).status).toBe(404);
    });
  });

  describe('accounts', () => {
    let account: any;

    it('works from the signed-in tenant only; a tenantId in the request is refused', async () => {
      const bad = await api.post('/api/v1/accounts', at, { name: 'Evil', tenantId: w.other.id });
      expect(bad.status).toBe(400);
      const ok = await api.post('/api/v1/accounts', at, { name: 'Acme Corp', industry: 'Manufacturing', website: 'https://acme.example', phone: '+15550100' });
      expect(ok.status).toBe(201);
      account = ok.body;
      expect(account.tenantId).toBe(w.acme.id);
      // a tenantId in the query string is ignored: you only ever see your own tenant
      const other = (await api.post('/api/v1/accounts', ot, { name: 'Other tenant account' })).body;
      const list = (await api.get(`/api/v1/accounts?tenantId=${w.other.id}`, at)).body;
      expect(list.map((a: any) => a.id)).not.toContain(other.id);
      expect(list.every((a: any) => a.tenantId === w.acme.id)).toBe(true);
    });

    it('lists, reads, edits and deletes within the tenant', async () => {
      expect((await api.get('/api/v1/accounts', at)).body.map((a: any) => a.id)).toContain(account.id);
      expect((await api.get(`/api/v1/accounts/${account.id}`, at)).body.name).toBe('Acme Corp');
      expect((await api.patch(`/api/v1/accounts/${account.id}`, at, { industry: 'Retail' })).body.industry).toBe('Retail');
      expect((await api.patch(`/api/v1/accounts/${account.id}`, at, { name: '' })).status).toBe(400);
      expect((await api.post('/api/v1/accounts', at, { name: 'x', website: 'javascript:alert(1)' })).status).toBe(400);
    });

    it('is invisible and untouchable from another tenant, and read-only for viewers', async () => {
      expect((await api.get('/api/v1/accounts', ot)).body.map((a: any) => a.id)).not.toContain(account.id);
      expect((await api.get(`/api/v1/accounts/${account.id}`, ot)).status).toBe(404);
      expect((await api.patch(`/api/v1/accounts/${account.id}`, ot, { name: 'mine' })).status).toBe(404);
      expect((await api.delete(`/api/v1/accounts/${account.id}`, ot)).status).toBe(404);
      expect((await api.get('/api/v1/accounts', vt)).status).toBe(200);
      expect((await api.post('/api/v1/accounts', vt, { name: 'nope' })).status).toBe(403);
      expect((await api.delete(`/api/v1/accounts/${account.id}`, vt)).status).toBe(403);
      expect((await api.delete(`/api/v1/accounts/${account.id}`, at)).status).toBe(200);
      expect((await api.get(`/api/v1/accounts/${account.id}`, at)).status).toBe(404);
    });
  });

  describe('tasks', () => {
    let task: any;
    let contact: any;

    it('creates validated tasks for the signed-in tenant', async () => {
      contact = (await api.post('/api/v1/contacts', at, { firstName: 'Tess', lastName: 'K' })).body;
      expect((await api.post('/api/v1/tasks', at, {})).status).toBe(400);
      expect((await api.post('/api/v1/tasks', at, { title: 'x', tenantId: w.other.id })).status).toBe(400);
      expect((await api.post('/api/v1/tasks', at, { title: 'x', status: 'bogus' })).status).toBe(400);
      expect((await api.post('/api/v1/tasks', at, { title: 'x', assignedTo: w.outsider.user.id })).status).toBe(400); // user of another tenant
      expect((await api.post('/api/v1/tasks', at, { title: 'x', contactId: uuid0 })).status).toBe(400);
      const ok = await api.post('/api/v1/tasks', at, { title: 'Call Tess', priority: 'high', dueDate: new Date(Date.now() + 864e5).toISOString(), assignedTo: w.viewer.user.id, contactId: contact.id });
      expect(ok.status).toBe(201);
      task = ok.body;
      expect(task).toMatchObject({ status: 'pending', priority: 'high', tenantId: w.acme.id });
    });

    it('filters, edits, completes and deletes', async () => {
      expect((await api.get('/api/v1/tasks?status=pending', at)).body.map((x: any) => x.id)).toContain(task.id);
      expect((await api.get('/api/v1/tasks?status=completed', at)).body).toHaveLength(0);
      expect((await api.get('/api/v1/tasks?mine=true', w.viewer.token)).body.map((x: any) => x.id)).toContain(task.id);
      expect((await api.get('/api/v1/tasks?mine=true', at)).body).toHaveLength(0);
      expect((await api.patch(`/api/v1/tasks/${task.id}`, at, { status: 'completed' })).body.status).toBe('completed');
      expect((await api.patch(`/api/v1/tasks/${task.id}`, at, { tenantId: w.other.id })).status).toBe(400);
      expect((await api.delete(`/api/v1/tasks/${task.id}`, at)).status).toBe(200);
      expect((await api.get(`/api/v1/tasks/${task.id}`, at)).status).toBe(404);
    });

    it('is tenant-isolated and read-only for viewers', async () => {
      const mine = (await api.post('/api/v1/tasks', at, { title: 'Private' })).body;
      expect((await api.get('/api/v1/tasks', ot)).body).toHaveLength(0);
      expect((await api.get(`/api/v1/tasks/${mine.id}`, ot)).status).toBe(404);
      expect((await api.patch(`/api/v1/tasks/${mine.id}`, ot, { status: 'cancelled' })).status).toBe(404);
      expect((await api.delete(`/api/v1/tasks/${mine.id}`, ot)).status).toBe(404);
      expect((await api.get('/api/v1/tasks', vt)).status).toBe(200);
      expect((await api.post('/api/v1/tasks', vt, { title: 'nope' })).status).toBe(403);
      expect((await api.patch(`/api/v1/tasks/${mine.id}`, vt, { status: 'completed' })).status).toBe(403);
    });
  });

  describe('notifications', () => {
    let adminNote: any;
    let viewerNote: any;

    beforeAll(async () => {
      adminNote = await t.prisma.notification.create({ data: { tenantId: w.acme.id, userId: w.admin.user.id, title: 'For admin', message: 'm', type: 'info' } });
      viewerNote = await t.prisma.notification.create({ data: { tenantId: w.acme.id, userId: w.viewer.user.id, title: 'For viewer', message: 'm', type: 'info' } });
      await t.prisma.notification.create({ data: { tenantId: w.other.id, userId: w.outsider.user.id, title: 'Other tenant', message: 'm', type: 'info' } });
    });

    it('shows each person only their own', async () => {
      expect((await api.get('/api/v1/notifications', at)).body.map((n: any) => n.title)).toEqual(['For admin']);
      expect((await api.get('/api/v1/notifications', vt)).body.map((n: any) => n.title)).toEqual(['For viewer']);
      expect((await api.get('/api/v1/notifications', ot)).body.map((n: any) => n.title)).toEqual(['Other tenant']);
      expect((await api.get(`/api/v1/notifications?userId=${w.viewer.user.id}`, at)).status).toBe(400);
      expect((await api.get(`/api/v1/notifications?tenantId=${w.other.id}`, at)).status).toBe(400);
    });

    it('counts and marks only your own', async () => {
      expect((await api.get('/api/v1/notifications/unread-count', at)).body).toEqual({ count: 1 });
      expect((await api.put(`/api/v1/notifications/${viewerNote.id}/read`, at)).status).toBe(404); // someone else's
      expect((await api.put(`/api/v1/notifications/${viewerNote.id}/read`, ot)).status).toBe(404); // another tenant's
      expect((await t.prisma.notification.findUnique({ where: { id: viewerNote.id } }))!.read).toBe(false);
      expect((await api.put(`/api/v1/notifications/${adminNote.id}/read`, at)).body.read).toBe(true);
      expect((await api.get('/api/v1/notifications/unread-count', at)).body).toEqual({ count: 0 });
      expect((await api.get('/api/v1/notifications?unread=true', vt)).body).toHaveLength(1);
      expect((await api.put('/api/v1/notifications/mark-all-read', at)).status).toBe(200);
      expect((await api.get('/api/v1/notifications/unread-count', vt)).body).toEqual({ count: 1 }); // not touched
      expect((await api.put('/api/v1/notifications/mark-all-read', vt)).status).toBe(200);
      expect((await api.get('/api/v1/notifications/unread-count', vt)).body).toEqual({ count: 0 });
    });

    it('cannot be forged for other people', async () => {
      const r = await api.post('/api/v1/notifications', at, { title: 'Phish', message: 'click', userId: w.viewer.user.id });
      expect([404, 405]).toContain(r.status);
      expect(await t.prisma.notification.count({ where: { title: 'Phish' } })).toBe(0);
    });
  });

  describe('activities', () => {
    it('records and reads activity for the signed-in tenant and user only', async () => {
      const contact = (await api.post('/api/v1/contacts', at, { firstName: 'Ada', lastName: 'L' })).body;
      expect((await api.post('/api/v1/activities', at, { type: 'note', entityType: 'contact', entityId: contact.id, description: 'Met at the conference', tenantId: w.other.id })).status).toBe(400);
      expect((await api.post('/api/v1/activities', at, { type: 'note', entityType: 'contact', entityId: contact.id, userId: w.viewer.user.id })).status).toBe(400);
      const ok = await api.post('/api/v1/activities', at, { type: 'note', entityType: 'contact', entityId: contact.id, description: 'Met at the conference' });
      expect(ok.status).toBe(201);
      expect(ok.body).toMatchObject({ tenantId: w.acme.id, userId: w.admin.user.id });
      expect((await api.get(`/api/v1/activities?entityType=contact&entityId=${contact.id}`, at)).body).toHaveLength(1);
      expect((await api.get('/api/v1/activities', ot)).body).toHaveLength(0);
      expect((await api.get(`/api/v1/activities/${ok.body.id}`, ot)).status).toBe(404);
      expect((await api.post('/api/v1/activities', vt, { type: 'note', entityType: 'contact', entityId: contact.id })).status).toBe(403);
      expect((await api.get(`/api/v1/activities?tenantId=${w.other.id}`, at)).status).toBe(400);
    });
  });

  describe('analytics', () => {
    it('reports only on the signed-in tenant', async () => {
      const mine = (await api.get('/api/v1/analytics/dashboard', at)).body;
      expect(mine.contacts).toBeGreaterThanOrEqual(1);
      const theirs = (await api.get('/api/v1/analytics/dashboard', ot)).body;
      expect(theirs).toMatchObject({ contacts: 0, leads: 0, opportunities: 0, tasks: 0, tickets: 0 });
      // asking for another tenant's numbers just returns your own
      expect((await api.get(`/api/v1/analytics/dashboard?tenantId=${w.acme.id}`, ot)).body).toMatchObject({ contacts: 0, leads: 0 });
      expect((await api.get('/api/v1/analytics/revenue', vt)).status).toBe(200);
      expect((await api.get('/api/v1/analytics/lead-conversion', at)).status).toBe(200);
      expect((await api.get('/api/v1/analytics/dashboard')).status).toBe(401);
    });
  });
});
