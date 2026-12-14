import { bootApp, TestApp } from './support/app';
import { Api, makeApi, uuid0 } from './support/http';
import { createWorld, nextIp, World } from './support/world';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('GDPR: find, export, anonymise and erase a data subject', () => {
  let t: TestApp;
  let api: Api;
  let w: World;
  let at: string;
  let ada: any;
  let grace: any;
  let opp: any;
  let quote: any;
  let ticket: any;

  async function populate(contact: any, withEmail: string) {
    await api.post('/api/v1/interactions', at, { channel: 'email', contactId: contact.id, subject: `Hello ${withEmail}`, body: 'Personal details inside' });
    const o = (await api.post('/api/v1/opportunities', at, { name: `Deal ${withEmail}`, amount: 1000, contactId: contact.id })).body;
    const q = (await api.post('/api/v1/quotes', at, { name: 'Q', contactId: contact.id, items: [{ description: 'Thing', quantity: 1, unitPrice: 10 }] })).body;
    const tk = (await api.post('/api/v1/tickets', at, { subject: 'Help', contactId: contact.id })).body;
    await t.prisma.ticket.update({ where: { id: tk.id }, data: { requesterEmail: withEmail } });
    await api.post(`/api/v1/tickets/${tk.id}/comments`, at, { body: 'public reply' });
    await api.post(`/api/v1/tickets/${tk.id}/comments`, at, { body: 'internal only', isInternal: true });
    return { o, q, tk };
  }

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
    at = w.admin.token;
    ada = (await api.post('/api/v1/contacts', at, { firstName: 'Ada', lastName: 'Lovelace', email: 'Ada@Example.com', phone: '+15550001', company: 'Analytical' })).body;
    grace = (await api.post('/api/v1/contacts', at, { firstName: 'Grace', lastName: 'Hopper', email: 'grace@example.com', company: 'Navy' })).body;
    ({ o: opp, q: quote, tk: ticket } = await populate(ada, 'ada@example.com'));
    await populate(grace, 'grace@example.com');
  });
  afterAll(() => t.close());

  it('is for admins only', async () => {
    expect((await api.get('/api/v1/gdpr/search?email=ada@example.com', w.viewer.token)).status).toBe(403);
    expect((await api.get(`/api/v1/gdpr/contacts/${ada.id}/export`, w.viewer.token)).status).toBe(403);
    expect((await api.post(`/api/v1/gdpr/contacts/${ada.id}/erase`, w.viewer.token, { confirm: true })).status).toBe(403);
    expect((await api.get('/api/v1/gdpr/search?email=ada@example.com')).status).toBe(401);
  });

  it('finds a person by email, ignoring case, within the tenant only', async () => {
    const r = await api.get('/api/v1/gdpr/search?email=ADA@example.com', at);
    expect(r.body.contacts.map((c: any) => c.id)).toEqual([ada.id]);
    expect((await api.get('/api/v1/gdpr/search?email=ada@example.com', w.outsider.token)).body.contacts).toHaveLength(0);
    expect((await api.get('/api/v1/gdpr/search?email=not-an-email', at)).status).toBe(400);
  });

  it('exports everything held about them, without internal notes', async () => {
    const r = await api.get(`/api/v1/gdpr/contacts/${ada.id}/export`, at);
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body.subject.email).toBe('Ada@Example.com');
    expect(r.body.interactions).toHaveLength(1);
    expect(r.body.opportunities.map((o: any) => o.id)).toEqual([opp.id]);
    expect(r.body.quotes[0].items).toHaveLength(1);
    const bodies = r.body.tickets[0].comments.map((c: any) => c.body);
    expect(bodies).toContain('public reply');
    expect(bodies).not.toContain('internal only');
    // nothing about the other person leaks in
    expect(JSON.stringify(r.body)).not.toContain('grace@example.com');
  });

  it('refuses other tenants, unknown ids and unknown types', async () => {
    expect((await api.get(`/api/v1/gdpr/contacts/${ada.id}/export`, w.outsider.token)).status).toBe(404);
    expect((await api.get(`/api/v1/gdpr/contacts/${uuid0}/export`, at)).status).toBe(404);
    expect((await api.get(`/api/v1/gdpr/users/${ada.id}/export`, at)).status).toBe(400);
  });

  it('needs an explicit confirmation before changing anything', async () => {
    expect((await api.post(`/api/v1/gdpr/contacts/${ada.id}/anonymize`, at, {})).status).toBe(400);
    expect((await api.post(`/api/v1/gdpr/contacts/${ada.id}/erase`, at, { confirm: false })).status).toBe(400);
    expect((await api.get(`/api/v1/contacts/${ada.id}`, at)).body.email).toBe('Ada@Example.com');
  });

  it('anonymises: removes the person but keeps the business history', async () => {
    const r = await api.post(`/api/v1/gdpr/contacts/${ada.id}/anonymize`, at, { confirm: true });
    expect(r.status).toBe(201);
    const c = (await api.get(`/api/v1/contacts/${ada.id}`, at)).body;
    expect(c).toMatchObject({ firstName: 'Anonymised', lastName: 'Contact', email: null, phone: null, company: null });
    expect(c.anonymizedAt).toBeTruthy();
    const exp = (await api.get(`/api/v1/gdpr/contacts/${ada.id}/export`, at)).body;
    expect(exp.interactions[0]).toMatchObject({ subject: null, body: null });
    expect((await t.prisma.ticket.findUnique({ where: { id: ticket.id } }))!.requesterEmail).toBeNull();
    expect((await api.get('/api/v1/gdpr/search?email=ada@example.com', at)).body.contacts).toHaveLength(0);
    expect((await api.get(`/api/v1/opportunities/${opp.id}`, at)).body.amount).toBeDefined();
    expect((await api.get(`/api/v1/quotes/${quote.id}`, at)).status).toBe(200);
    expect((await api.post(`/api/v1/gdpr/contacts/${ada.id}/anonymize`, at, { confirm: true })).status).toBe(400);
  });

  it('erases: removes the person and their messages, detaches commercial records', async () => {
    const r = await api.post(`/api/v1/gdpr/contacts/${grace.id}/erase`, at, { confirm: true });
    expect(r.status).toBe(201);
    expect(await t.prisma.contact.findUnique({ where: { id: grace.id } })).toBeNull();
    expect(await t.prisma.interaction.count({ where: { contactId: grace.id } })).toBe(0);
    const kept = await t.prisma.opportunity.findFirst({ where: { tenantId: w.acme.id, name: 'Deal grace@example.com' } });
    expect(kept).toBeTruthy();
    expect(kept!.contactId).toBeNull();
    expect((await t.prisma.ticket.findFirst({ where: { tenantId: w.acme.id, requesterEmail: 'grace@example.com' } }))).toBeNull();
    expect((await api.get(`/api/v1/gdpr/contacts/${grace.id}/export`, at)).status).toBe(404);
  });

  it('handles leads too', async () => {
    const lead = (await api.post('/api/v1/leads', at, { firstName: 'Linus', lastName: 'T', email: 'linus@example.com' })).body;
    await api.post('/api/v1/interactions', at, { channel: 'call', leadId: lead.id, subject: 'Intro call' });
    expect((await api.get(`/api/v1/gdpr/leads/${lead.id}/export`, at)).body.interactions).toHaveLength(1);
    expect((await api.post(`/api/v1/gdpr/leads/${lead.id}/anonymize`, at, { confirm: true })).status).toBe(201);
    expect((await api.get(`/api/v1/leads/${lead.id}`, at)).body).toMatchObject({ firstName: 'Anonymised', email: null });
    expect((await api.post(`/api/v1/gdpr/leads/${lead.id}/erase`, at, { confirm: true })).status).toBe(201);
    expect(await t.prisma.lead.findUnique({ where: { id: lead.id } })).toBeNull();
  });

  it('writes every request to the audit trail without personal data', async () => {
    const r = await api.get('/api/v1/audit/logs?action=gdpr.&pageSize=50', at);
    const actions = r.body.items.map((i: any) => i.action);
    for (const a of ['gdpr.searched', 'gdpr.exported', 'gdpr.anonymized', 'gdpr.erased']) expect(actions).toContain(a);
    expect(JSON.stringify(r.body.items)).not.toMatch(/example\.com|Lovelace|Hopper/);
  });
});
