import { bootApp, TestApp } from './support/app';
import { Api, makeApi, uuid0 } from './support/http';
import { createWorld, nextIp, World } from './support/world';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('Lead conversion, CSV contact import and one-to-one email', () => {
  let t: TestApp;
  let api: Api;
  let w: World;
  let at: string;
  let vt: string;
  let ot: string;

  const csv = (text: string, name = 'contacts.csv') => ({ name, type: 'text/csv', data: Buffer.from(text) });
  const imp = (token: string | null, text: string, qs = '', name?: string) => api.upload(`/api/v1/contacts/import${qs}`, token, csv(text, name));

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
    at = w.admin.token;
    vt = w.viewer.token;
    ot = w.outsider.token;
  });
  afterAll(() => t.close());

  describe('converting a lead', () => {
    let lead: any;

    it('creates the contact and a deal, carries history across and marks the lead converted', async () => {
      lead = (await api.post('/api/v1/leads', at, { firstName: 'Linus', lastName: 'T', email: 'Linus@Kernel.test', phone: '+15550002', company: 'Kernel', jobTitle: 'Architect', leadSource: 'referral' })).body;
      await api.post('/api/v1/interactions', at, { channel: 'call', leadId: lead.id, subject: 'Intro call', outcome: 'connected' });
      const seq = (await api.post('/api/v1/engagement/sequences', at, { name: 'S', steps: [{ dayOffset: 0, type: 'call' }] })).body;
      await api.post(`/api/v1/engagement/sequences/${seq.id}/enroll`, at, { leadIds: [lead.id] });

      const r = await api.post(`/api/v1/leads/${lead.id}/convert`, at, { createDeal: true, dealName: 'Kernel rollout', dealAmount: 12000 });
      expect(r.status).toBe(201);
      expect(r.body.existingContact).toBe(false);
      expect(r.body.contact).toMatchObject({ firstName: 'Linus', company: 'Kernel', jobTitle: 'Architect', leadSource: 'referral' });
      expect(r.body.opportunity).toMatchObject({ name: 'Kernel rollout', stage: 'Prospecting', contactId: r.body.contact.id });
      expect(Number(r.body.opportunity.amount)).toBe(12000);
      expect(r.body.lead).toMatchObject({ status: 'converted', convertedContactId: r.body.contact.id });
      expect(r.body.lead.convertedAt).toBeTruthy();

      const timeline = (await api.get(`/api/v1/interactions/timeline/contact/${r.body.contact.id}`, at)).body;
      expect(JSON.stringify(timeline)).toContain('Intro call');
      expect(await t.prisma.sequenceEnrollment.count({ where: { leadId: lead.id, status: 'active' } })).toBe(0);
      expect(await t.prisma.stageHistory.count({ where: { opportunityId: r.body.opportunity.id } })).toBe(1);
    });

    it('cannot be converted twice', async () => {
      expect((await api.post(`/api/v1/leads/${lead.id}/convert`, at, {})).status).toBe(409);
      expect(await t.prisma.contact.count({ where: { tenantId: w.acme.id, email: { equals: 'linus@kernel.test', mode: 'insensitive' } } })).toBe(1);
    });

    it('re-uses an existing contact with the same email instead of duplicating it', async () => {
      const existing = (await api.post('/api/v1/contacts', at, { firstName: 'Grace', lastName: 'H', email: 'grace@navy.test' })).body;
      const l2 = (await api.post('/api/v1/leads', at, { firstName: 'Grace', lastName: 'Hopper', email: 'GRACE@navy.test' })).body;
      const r = await api.post(`/api/v1/leads/${l2.id}/convert`, at, {});
      expect(r.body.existingContact).toBe(true);
      expect(r.body.contact.id).toBe(existing.id);
      expect(r.body.opportunity).toBeNull();
      expect(await t.prisma.contact.count({ where: { tenantId: w.acme.id, email: { equals: 'grace@navy.test', mode: 'insensitive' } } })).toBe(1);
    });

    it('is permission-checked, tenant-scoped, validated and audited', async () => {
      const l3 = (await api.post('/api/v1/leads', at, { firstName: 'Ada', lastName: 'L', email: 'ada@x.test' })).body;
      expect((await api.post(`/api/v1/leads/${l3.id}/convert`, vt, {})).status).toBe(403);
      expect((await api.post(`/api/v1/leads/${l3.id}/convert`, ot, {})).status).toBe(404);
      expect((await api.post(`/api/v1/leads/${uuid0}/convert`, at, {})).status).toBe(404);
      expect((await api.post(`/api/v1/leads/${l3.id}/convert`, at, { dealAmount: -5 })).status).toBe(400);
      expect((await api.post(`/api/v1/leads/${l3.id}/convert`, at, { contactId: 'x' })).status).toBe(400);
      expect((await api.get('/api/v1/audit/logs?action=lead.converted', at)).body.total).toBe(2);
    });

    it('summarises lead sources with conversion rates', async () => {
      await api.post('/api/v1/leads', at, { firstName: 'W1', lastName: 'x', leadSource: 'website' });
      await api.post('/api/v1/leads', at, { firstName: 'W2', lastName: 'x', leadSource: 'website' });
      const r = (await api.get('/api/v1/leads/stats/sources', at)).body;
      const ref = r.find((x: any) => x.source === 'referral');
      expect(ref).toMatchObject({ total: 1, converted: 1, conversionRate: 100 });
      expect(r.find((x: any) => x.source === 'website')).toMatchObject({ total: 2, converted: 0, conversionRate: 0 });
      expect((await api.get('/api/v1/leads/stats/sources', ot)).body).toEqual([]);
    });
  });

  describe('CSV import', () => {
    const header = 'First Name,Last Name,Email,Phone,Company\n';

    it('previews by default without saving anything', async () => {
      const before = await t.prisma.contact.count({ where: { tenantId: w.acme.id } });
      const r = await imp(at, `${header}Ada,Lovelace,ada@import.test,+15550001,Analytical\nAlan,Turing,alan@import.test,,Bletchley\n`);
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ total: 2, valid: 2, imported: 0, dryRun: true, duplicates: 0, invalid: 0 });
      expect(await t.prisma.contact.count({ where: { tenantId: w.acme.id } })).toBe(before);
    });

    it('imports valid rows, skips duplicates, and reports bad rows by line number', async () => {
      await api.post('/api/v1/contacts', at, { firstName: 'Already', lastName: 'Here', email: 'here@import.test' });
      const text = [
        'Name,E-mail,Mobile,Organisation,Job Title,Favourite colour',
        'Ada Lovelace,ada@import.test,+15550001,Analytical,Mathematician,blue',
        'Here Already,HERE@import.test,,,,', // duplicate of an existing contact (case-insensitive)
        'Ada Again,ada@import.test,,,,', // duplicate inside the file
        'Nolast,nolast@import.test,,,,', // one word: no last name
        'Bad Email,not-an-email,,,,',
        'Bad Phone,bp@import.test,call me,,,',
        'Zed Z,,,,,',
      ].join('\n');
      const r = await imp(at, text, '?dryRun=false');
      expect(r.body).toMatchObject({ total: 7, valid: 2, imported: 2, duplicates: 2, invalid: 3, dryRun: false });
      expect(r.body.errors.map((e: any) => e.row)).toEqual([5, 6, 7]);
      expect(r.body.errors[0].message).toMatch(/last name/i);
      expect(r.body.duplicateEmails).toEqual(['here@import.test', 'ada@import.test']);
      expect(r.body.unmappedColumns).toEqual(['Favourite colour']);
      const ada = await t.prisma.contact.findFirst({ where: { tenantId: w.acme.id, email: 'ada@import.test' } });
      expect(ada).toMatchObject({ firstName: 'Ada', lastName: 'Lovelace', company: 'Analytical', jobTitle: 'Mathematician', phone: '+15550001' });
      expect(await t.prisma.contact.count({ where: { tenantId: w.acme.id, email: 'zed@x' } })).toBe(0);
      expect(await t.prisma.contact.findFirst({ where: { tenantId: w.acme.id, firstName: 'Zed' } })).toBeTruthy();
    });

    it('re-importing the same file adds nothing', async () => {
      const r = await imp(at, `${header}Ada,Lovelace,ada@import.test,,\n`, '?dryRun=false');
      expect(r.body).toMatchObject({ imported: 0, duplicates: 1 });
    });

    it('accepts a byte-order mark and quoted fields', async () => {
      const bom = String.fromCharCode(0xfeff);
      const r = await imp(at, `${bom}${header}"Grace","Hopper","g@import.test","","Navy, Inc."\n`, '?dryRun=false');
      expect(r.body.imported).toBe(1);
      expect((await t.prisma.contact.findFirst({ where: { tenantId: w.acme.id, email: 'g@import.test' } }))!.company).toBe('Navy, Inc.');
    });

    it('rejects unusable files', async () => {
      expect((await imp(at, 'a,b\n1,2\n')).status).toBe(400); // no name column
      expect((await imp(at, header)).status).toBe(400); // no rows
      expect((await imp(at, `${header}A,B,a@b.co,,\n`, '', 'contacts.txt')).status).toBe(400); // not .csv
      expect((await api.post('/api/v1/contacts/import', at, {})).status).toBe(400); // no file
      const many = header + Array.from({ length: 5001 }, (_, i) => `F${i},L${i},u${i}@many.test,,`).join('\n');
      expect((await imp(at, many)).status).toBe(400);
    });

    it('is permission-checked, tenant-scoped and audited', async () => {
      // the import route is rate limited per client, and the tests above used up this client's quota
      const fresh = makeApi(t.url, nextIp());
      const imp = (token: string | null, text: string, qs = '') => fresh.upload(`/api/v1/contacts/import${qs}`, token, csv(text));
      expect((await imp(vt, `${header}A,B,vv@b.co,,\n`, '?dryRun=false')).status).toBe(403);
      expect((await imp(null, `${header}A,B,a@b.co,,\n`)).status).toBe(401);
      await imp(ot, `${header}Ada,Lovelace,ada@import.test,,\n`, '?dryRun=false'); // same email in another tenant is fine
      expect(await t.prisma.contact.count({ where: { tenantId: w.other.id, email: 'ada@import.test' } })).toBe(1);
      expect((await api.get('/api/v1/audit/logs?action=contacts.imported', at)).body.total).toBe(3);
    });
  });

  describe('sending an email', () => {
    let contact: any;
    let lead: any;

    beforeAll(async () => {
      contact = (await api.post('/api/v1/contacts', at, { firstName: 'Ada', lastName: 'L', email: 'ada@mail.test' })).body;
      lead = (await api.post('/api/v1/leads', at, { firstName: 'Lee', lastName: 'D' })).body; // no email address
    });

    it('records a dry-run send on the timeline and says nothing left the server', async () => {
      const r = await api.post('/api/v1/interactions/email', at, { contactId: contact.id, subject: 'Hello Ada', body: 'Line one\nLine two' });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ channel: 'email', direction: 'outbound', subject: 'Hello Ada', delivery: 'dry_run', metadata: { status: 'sent', dryRun: true } });
      expect(r.body.userId).toBe(w.admin.user.id);
      expect(JSON.stringify((await api.get(`/api/v1/interactions/timeline/contact/${contact.id}`, at)).body)).toContain('Hello Ada');
    });

    it('validates who it goes to and what it says', async () => {
      const send = (b: Record<string, unknown>, token = at) => api.post('/api/v1/interactions/email', token, { subject: 'S', body: 'B', ...b });
      expect((await send({})).status).toBe(400);
      expect((await send({ contactId: contact.id, leadId: lead.id })).status).toBe(400);
      expect((await send({ leadId: lead.id })).status).toBe(400); // lead has no email
      expect((await send({ contactId: contact.id, subject: 'Line1\nBcc: evil@x.test' })).status).toBe(400);
      expect((await send({ contactId: contact.id, body: '' })).status).toBe(400);
      expect((await send({ contactId: uuid0 })).status).toBe(404);
      expect((await send({ contactId: contact.id }, ot)).status).toBe(404);
      expect((await send({ contactId: contact.id }, vt)).status).toBe(403);
    });

    it('refuses clearly when real sending is on but SMTP is not set up', async () => {
      const prev = { dry: process.env.OUTBOUND_DRY_RUN, smtp: process.env.SMTP_HOST };
      process.env.OUTBOUND_DRY_RUN = 'false';
      process.env.SMTP_HOST = '';
      try {
        const r = await api.post('/api/v1/interactions/email', at, { contactId: contact.id, subject: 'S', body: 'B' });
        expect(r.status).toBe(503);
        expect(JSON.stringify(r.body)).toMatch(/not set up/);
      } finally {
        process.env.OUTBOUND_DRY_RUN = prev.dry;
        if (prev.smtp === undefined) delete process.env.SMTP_HOST;
        else process.env.SMTP_HOST = prev.smtp;
      }
    });
  });
});
