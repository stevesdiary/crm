import { bootApp, TestApp } from './support/app';
import { Api, makeApi } from './support/http';
import { createWorld, nextIp, World } from './support/world';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('Sales engagement: templates, sequences, dialer, meetings', () => {
  let t: TestApp;
  let api: Api;
  let w: World;
  let at: string;
  let contact: any;
  let lead: any;
  let tpl: any;
  let seq: any;

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
    at = w.admin.token;
    contact = (await api.post('/api/v1/contacts', at, { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com', phone: '+15550001', company: 'Analytical' })).body;
    lead = (await api.post('/api/v1/leads', at, { firstName: 'Linus', lastName: 'T', email: 'l@x.com', phone: '+15550002', company: 'Kernel' })).body;
  });
  afterAll(() => t.close());

  describe('templates', () => {
    it('merges contact and sender fields', async () => {
      const created = await api.post('/api/v1/engagement/templates', at, {
        name: 'Intro', subject: 'Hi {{firstName}}',
        body: '<p>Hello {{firstName}} from {{company}} <b>{{senderName}}</b></p>',
      });
      expect(created.status).toBe(201);
      tpl = created.body;
      const r = await api.post(`/api/v1/engagement/templates/${tpl.id}/render`, at, { contactId: contact.id });
      expect(r.body.subject).toBe('Hi Ada');
      expect(r.body.html).toContain('Analytical');
      expect(r.body.html).toContain('Admin');
    });
  });

  describe('sequences', () => {
    it('validates that email steps need a template', async () => {
      expect((await api.post('/api/v1/engagement/sequences', at, { name: 'Seq', steps: [{ dayOffset: 0, type: 'email' }] })).status).toBe(400);
    });

    it('enrols people once and runs due steps without sending real email', async () => {
      const created = await api.post('/api/v1/engagement/sequences', at, {
        name: 'Seq', steps: [{ dayOffset: 0, type: 'email', templateId: tpl.id }, { dayOffset: 2, type: 'call' }],
      });
      expect(created.status).toBe(201);
      seq = created.body;
      const enrol = await api.post(`/api/v1/engagement/sequences/${seq.id}/enroll`, at, { contactIds: [contact.id], leadIds: [lead.id] });
      expect(enrol.body.enrolled).toBe(2);
      const again = await api.post(`/api/v1/engagement/sequences/${seq.id}/enroll`, at, { contactIds: [contact.id] });
      expect(again.body).toMatchObject({ enrolled: 0, skipped: 1 });
      const run = await api.post('/api/v1/engagement/sequences/run-due', at);
      expect(run.body.executed).toBeGreaterThanOrEqual(1);
    });
  });

  describe('power dialer', () => {
    it('queues people with phone numbers', async () => {
      const r = await api.get('/api/v1/engagement/dialer/queue', at);
      expect(r.body.length).toBeGreaterThanOrEqual(1);
      expect(r.body[0].phone).toBeTruthy();
    });

    it('a connected call advances the lead to "contacted"', async () => {
      const call = await api.post('/api/v1/engagement/calls', at, { leadId: lead.id, outcome: 'connected', durationSec: 60, notes: 'good' });
      expect(call.status).toBe(201);
      expect((await api.get(`/api/v1/leads/${lead.id}`, at)).body.status).toBe('contacted');
    });
  });

  describe('meeting scheduler', () => {
    it('offers slots, books one, and rejects double booking', async () => {
      const type = await api.post('/api/v1/engagement/meeting-types', at, { name: 'Demo', durationMin: 30 });
      expect(type.status).toBe(201);
      expect(type.body.slug).toBe('demo');
      const day = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
      const slots = await api.get(`/api/v1/engagement/meeting-types/${type.body.id}/slots?date=${day}`, at);
      expect(slots.body.slots).toHaveLength(16);
      const booked = await api.post('/api/v1/engagement/meetings', at, { title: 'Demo', meetingTypeId: type.body.id, contactId: contact.id, startsAt: slots.body.slots[0] });
      expect(booked.status).toBe(201);
      const clash = await api.post('/api/v1/engagement/meetings', at, { title: 'Clash', meetingTypeId: type.body.id, startsAt: booked.body.startsAt });
      expect(clash.status).toBe(409);
    });
  });
});
