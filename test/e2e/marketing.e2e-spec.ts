import { bootApp, TestApp } from './support/app';
import { Api, makeApi } from './support/http';
import { createWorld, nextIp, World } from './support/world';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('Marketing: campaigns, landing pages, tracking and unsubscribe', () => {
  let t: TestApp;
  let api: Api;
  let w: World;
  let at: string;
  let listId: string;
  let campaign: any;
  let token: string;

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
    at = w.admin.token;
    await api.post('/api/v1/contacts', at, { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com', company: 'Analytical' });
    listId = (await api.post('/api/v1/smart-lists', at, {
      name: 'Analytical', entityType: 'contact', filters: [{ field: 'company', op: 'eq', value: 'analytical' }],
    })).body.id;
  });
  afterAll(() => t.close());

  it('creates a landing page with a slug', async () => {
    const r = await api.post('/api/v1/marketing/landing-pages', at, { title: 'Spring Promo', headline: '20% off', body: 'Sign up', published: true });
    expect(r.status).toBe(201);
    expect(r.body.slug).toBe('spring-promo');
  });

  it('previews the audience from a smart list', async () => {
    campaign = (await api.post('/api/v1/marketing/campaigns', at, {
      name: 'Promo', channel: 'email', subject: 'Hi {{firstName}}', content: '<p>Hello {{firstName}}</p>', smartListId: listId,
    })).body;
    expect((await api.get(`/api/v1/marketing/campaigns/${campaign.id}/audience`, at)).body.count).toBe(1);
  });

  it('sends in dry-run mode (nothing leaves the process) and only once', async () => {
    const r = await api.post(`/api/v1/marketing/campaigns/${campaign.id}/send`, at);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ sent: 1, dryRun: true });
    expect((await api.post(`/api/v1/marketing/campaigns/${campaign.id}/send`, at)).status).toBe(409);
  });

  it('is honest that social publishing is not implemented', async () => {
    const social = await api.post('/api/v1/marketing/campaigns', at, { name: 'Social', channel: 'social', content: 'post' });
    expect((await api.post(`/api/v1/marketing/campaigns/${social.body.id}/send`, at)).status).toBe(409);
  });

  describe('engagement funnel', () => {
    beforeAll(async () => {
      const rec = await t.prisma.campaignRecipient.findFirst({ where: { campaignId: campaign.id } });
      token = rec!.token;
    });

    it('records opens via a cross-origin-safe tracking pixel', async () => {
      const r = await api.get(`/api/v1/public/m/open/${token}`);
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toMatch(/^image\/gif/);
      expect(r.headers['cross-origin-resource-policy']).toBe('cross-origin');
    });

    it('records clicks when the landing page is visited with the recipient token', async () => {
      const r = await api.get(`/api/v1/public/${w.acme.domain}/landing/spring-promo?r=${token}`);
      expect(r.status).toBe(200);
      expect(r.body.headline).toBe('20% off');
    });

    it('converts a visitor into a lead and attributes it to the campaign', async () => {
      const r = await api.post(`/api/v1/public/${w.acme.domain}/landing/spring-promo/submit`, null, { firstName: 'New', lastName: 'Person', email: 'new@example.com', r: token });
      expect(r.status).toBe(201);
      const stats = await api.get(`/api/v1/marketing/campaigns/${campaign.id}/stats`, at);
      expect(stats.body).toMatchObject({ sent: 1, opened: 1, clicked: 1, converted: 1, conversionRate: 100 });
      const leads = await api.get('/api/v1/leads', at);
      expect(leads.body.some((l: any) => l.email === 'new@example.com' && l.leadSource === 'landing_page')).toBe(true);
    });

    it('unsubscribed contacts drop out of future audiences', async () => {
      expect((await api.get(`/api/v1/public/m/unsubscribe/${token}`)).status).toBe(200);
      const next = await api.post('/api/v1/marketing/campaigns', at, { name: 'Again', channel: 'email', subject: 's', content: 'c', smartListId: listId });
      expect((await api.get(`/api/v1/marketing/campaigns/${next.body.id}/audience`, at)).body.count).toBe(0);
    });

    it('summarises marketing activity', async () => {
      const r = await api.get('/api/v1/marketing/overview', at);
      expect(r.body.landingPages.submissions).toBe(1);
    });
  });
});
