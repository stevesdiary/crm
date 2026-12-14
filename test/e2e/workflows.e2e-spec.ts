import { bootApp, TestApp } from './support/app';
import { Api, makeApi, waitFor } from './support/http';
import { createWorld, nextIp, World } from './support/world';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('Workflows (automation rules)', () => {
  let t: TestApp;
  let api: Api;
  let w: World;
  let at: string;
  let ot: string;

  const make = async (token: string, body: Record<string, unknown>) => (await api.post('/api/v1/workflows', token, body)).body;
  const execs = (id: string) => t.prisma.workflowExecution.findMany({ where: { workflowId: id }, orderBy: { createdAt: 'asc' } });

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
    at = w.admin.token;
    ot = w.outsider.token;
  });
  afterAll(() => t.close());

  describe('definitions', () => {
    it('rejects viewers and anonymous callers', async () => {
      expect((await api.get('/api/v1/workflows', w.viewer.token)).status).toBe(403);
      expect((await api.post('/api/v1/workflows', w.viewer.token, { name: 'x', trigger: 'lead.created', actions: [{ type: 'notify', title: 'a', message: 'b' }] })).status).toBe(403);
      expect((await api.get('/api/v1/workflows')).status).toBe(401);
    });

    it('describes what can be built', async () => {
      const m = (await api.get('/api/v1/workflows/meta', at)).body;
      expect(m.triggers.map((x: any) => x.event)).toContain('ticket.created');
      expect(m.actionTypes).toEqual(['create_task', 'notify', 'update_field']);
      expect(m.fields['lead.created']).toContain('leadSource');
    });

    it('validates triggers, conditions and actions with a 400', async () => {
      const bad = (extra: Record<string, unknown>) => api.post('/api/v1/workflows', at, { name: 'x', trigger: 'lead.created', actions: [{ type: 'notify', title: 'a', message: 'b' }], ...extra });
      expect((await bad({ trigger: 'nope' })).status).toBe(400);
      expect((await bad({ actions: [] })).status).toBe(400);
      expect((await bad({ actions: [{ type: 'run_script', code: 'x' }] })).status).toBe(400);
      expect((await bad({ conditions: [{ field: '__proto__', op: 'exists' }] })).status).toBe(400);
      expect((await bad({ name: '' })).status).toBe(400);
      expect((await bad({ unexpected: true })).status).toBe(400);
    });

    it('dry-runs a sample without changing anything', async () => {
      const wf = await make(at, {
        name: 'Dry run', trigger: 'opportunity.stage_changed',
        conditions: [{ field: 'toStage', op: 'eq', value: 'Closed Won' }, { field: 'amount', op: 'gte', value: 1000 }],
        actions: [{ type: 'create_task', title: 'Onboard {{name}}', dueInDays: 2 }],
      });
      const hit = await api.post(`/api/v1/workflows/${wf.id}/test`, at, { sample: { name: 'Big deal', toStage: 'Closed Won', amount: 5000 } });
      expect(hit.body.matched).toBe(true);
      expect(hit.body.wouldRun[0]).toMatchObject({ type: 'create_task', title: 'Onboard Big deal', dueInDays: 2 });
      const miss = await api.post(`/api/v1/workflows/${wf.id}/test`, at, { sample: { toStage: 'Closed Won', amount: 10 } });
      expect(miss.body).toEqual({ matched: false, wouldRun: [] });
      expect(await t.prisma.task.count({ where: { tenantId: w.acme.id } })).toBe(0);
    });
  });

  describe('running', () => {
    it('runs a task and a notification when a matching lead arrives, and ignores others', async () => {
      const wf = await make(at, {
        name: 'Referral follow-up', trigger: 'lead.created',
        conditions: [{ field: 'leadSource', op: 'eq', value: 'referral' }],
        actions: [
          { type: 'create_task', title: 'Call {{firstName}} {{lastName}} ({{company}})', description: 'Referred lead', priority: 'high', dueInDays: 1 },
          { type: 'notify', title: 'New referral', message: '{{firstName}} from {{company}} was referred' },
        ],
      });
      await api.post('/api/v1/leads', at, { firstName: 'Skip', lastName: 'Me', email: 's@x.test', leadSource: 'website' });
      await api.post('/api/v1/leads', at, { firstName: 'Linus', lastName: 'T', email: 'l@x.test', company: 'Kernel', leadSource: 'Referral' });
      await waitFor(async () => (await execs(wf.id)).length >= 1);

      const [run] = await execs(wf.id);
      expect(run.status).toBe('success');
      const task = await t.prisma.task.findFirst({ where: { tenantId: w.acme.id, title: 'Call Linus T (Kernel)' } });
      expect(task).toMatchObject({ priority: 'high', description: 'Referred lead' });
      expect(task!.dueDate!.getTime()).toBeGreaterThan(Date.now());
      const note = await t.prisma.notification.findFirst({ where: { tenantId: w.acme.id, type: 'workflow' } });
      expect(note).toMatchObject({ title: 'New referral', message: 'Linus from Kernel was referred', read: false });
      expect(note!.userId).toBe(w.admin.user.id); // admins only
      expect(await t.prisma.task.count({ where: { tenantId: w.acme.id, title: { contains: 'Skip' } } })).toBe(0);
      expect((await t.prisma.workflow.findUnique({ where: { id: wf.id } }))!.runCount).toBe(1);
    });

    it('escalates a portal ticket and recalculates its SLA deadlines', async () => {
      const wf = await make(at, {
        name: 'Escalate portal tickets', trigger: 'ticket.created',
        conditions: [{ field: 'channel', op: 'eq', value: 'portal' }],
        actions: [{ type: 'update_field', field: 'priority', value: 'urgent' }, { type: 'update_field', field: 'assignedTo', value: w.admin.user.id }],
      });
      await api.post(`/api/v1/public/${w.acme.domain}/tickets`, null, { subject: 'Down!', description: 'help', email: 'c@x.test' });
      await waitFor(async () => (await execs(wf.id)).length >= 1);
      const tk = await t.prisma.ticket.findFirst({ where: { tenantId: w.acme.id, subject: 'Down!' } });
      expect(tk).toMatchObject({ priority: 'urgent', assignedTo: w.admin.user.id });
      const mins = (tk!.resolutionDueAt!.getTime() - tk!.createdAt.getTime()) / 60_000;
      expect(mins).toBeLessThan(24 * 60); // urgent deadline, not the 'medium' one it was created with
      expect((await execs(wf.id))[0].status).toBe('success');
    });

    it('reacts to an accepted quote above a threshold', async () => {
      const wf = await make(at, {
        name: 'Big win', trigger: 'quote.accepted', conditions: [{ field: 'total', op: 'gt', value: 100 }],
        actions: [{ type: 'notify', title: 'Quote {{number}} accepted', message: 'Total {{currency}} {{total}}' }],
      });
      const q = (await api.post('/api/v1/quotes', at, { name: 'Q', items: [{ description: 'Thing', quantity: 2, unitPrice: 100 }] })).body;
      await api.post(`/api/v1/quotes/${q.id}/accept`, at);
      await waitFor(async () => (await execs(wf.id)).length >= 1);
      const note = await t.prisma.notification.findFirst({ where: { tenantId: w.acme.id, title: `Quote ${q.number} accepted` } });
      expect(note!.message).toBe('Total USD 200');
    });

    it('stops at a failing action and records why', async () => {
      const stranger = w.outsider.user.id; // a user in another tenant
      const wf = await make(at, {
        name: 'Broken', trigger: 'contact.created',
        actions: [{ type: 'create_task', title: 'Assigned wrongly', assignTo: stranger }, { type: 'notify', title: 'Should not run', message: 'x' }],
      });
      await api.post('/api/v1/contacts', at, { firstName: 'Ada', lastName: 'L', email: 'ada@x.test' });
      await waitFor(async () => (await execs(wf.id)).length >= 1);
      const [run] = await execs(wf.id);
      expect(run.status).toBe('failed');
      expect(run.error).toMatch(/no longer exists/);
      expect(await t.prisma.task.count({ where: { title: 'Assigned wrongly' } })).toBe(0);
      expect(await t.prisma.notification.count({ where: { title: 'Should not run' } })).toBe(0);
    });

    it('keeps tenants apart', async () => {
      const theirs = await make(ot, { name: 'Other tenant', trigger: 'contact.created', actions: [{ type: 'notify', title: 'Leak', message: 'x' }] });
      await api.post('/api/v1/contacts', at, { firstName: 'Zed', lastName: 'Z', email: 'z@x.test' });
      await new Promise((r) => setTimeout(r, 400));
      expect(await execs(theirs.id)).toHaveLength(0);
      expect((await api.get(`/api/v1/workflows/${theirs.id}`, at)).status).toBe(404);
      expect((await api.patch(`/api/v1/workflows/${theirs.id}`, at, { name: 'hijack' })).status).toBe(404);
      expect((await api.delete(`/api/v1/workflows/${theirs.id}`, at)).status).toBe(404);
      expect((await api.get('/api/v1/workflows', ot)).body.map((x: any) => x.name)).toEqual(['Other tenant']);
    });
  });

  describe('managing', () => {
    it('can be switched off, edited with re-validation, inspected and deleted, all audited', async () => {
      const wf = await make(at, { name: 'Toggle me', trigger: 'lead.created', actions: [{ type: 'notify', title: 'Lead', message: 'x' }] });
      const off = await api.post(`/api/v1/workflows/${wf.id}/toggle`, at);
      expect(off.body.active).toBe(false);
      await api.post('/api/v1/leads', at, { firstName: 'Quiet', lastName: 'Lead', email: 'q@x.test' });
      await new Promise((r) => setTimeout(r, 300));
      expect(await execs(wf.id)).toHaveLength(0);
      // changing the trigger re-checks the actions against it
      const bad = await api.patch(`/api/v1/workflows/${wf.id}`, at, { trigger: 'quote.accepted', actions: [{ type: 'update_field', field: 'status', value: 'lost' }] });
      expect(bad.status).toBe(400);
      expect((await api.patch(`/api/v1/workflows/${wf.id}`, at, { name: 'Renamed', conditions: [{ field: 'company', op: 'exists' }] })).body).toMatchObject({ name: 'Renamed' });
      expect((await api.get(`/api/v1/workflows/${wf.id}/executions`, at)).body).toEqual([]);
      expect((await api.delete(`/api/v1/workflows/${wf.id}`, at)).status).toBe(200);
      const actions = (await api.get('/api/v1/audit/logs?action=workflow.&pageSize=100', at)).body.items.map((i: any) => i.action);
      for (const a of ['workflow.created', 'workflow.disabled', 'workflow.updated', 'workflow.deleted']) expect(actions).toContain(a);
    });
  });
});
