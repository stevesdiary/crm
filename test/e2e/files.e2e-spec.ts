import { bootApp, TestApp } from './support/app';
import { Api, makeApi, uuid0 } from './support/http';
import { createWorld, nextIp, World } from './support/world';
import { ObjectStorage } from '../../src/files/object-storage';
import { safeFilename } from '../../src/files/files.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
class MemoryStorage extends ObjectStorage {
  objects = new Map<string, { body: Buffer; type: string }>();
  configured = true;
  isConfigured() { return this.configured; }
  async put(key: string, body: Buffer, type: string) { this.objects.set(key, { body, type }); }
  async remove(key: string) { this.objects.delete(key); }
  async signedDownloadUrl(key: string, filename: string, seconds: number) { return `https://files.test/${encodeURIComponent(key)}?name=${encodeURIComponent(filename)}&exp=${seconds}`; }
}

const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(50)]);

describe('Files', () => {
  let t: TestApp;
  let api: Api;
  let w: World;
  let at: string;
  let ot: string;
  let store: MemoryStorage;
  let contact: any;

  beforeAll(async () => {
    store = new MemoryStorage();
    t = await bootApp((b) => b.overrideProvider(ObjectStorage).useValue(store));
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
    at = w.admin.token;
    ot = w.outsider.token;
    contact = (await api.post('/api/v1/contacts', at, { firstName: 'Ada', lastName: 'L', email: 'ada@x.test' })).body;
  });
  afterAll(() => t.close());

  const up = (token: string | null, name: string, type: string, data: Buffer, qs: string) => api.upload(`/api/v1/files/upload?${qs}`, token, { name, type, data });

  describe('uploading', () => {
    it('requires sign-in and the right permission', async () => {
      expect((await up(null, 'a.pdf', 'application/pdf', PDF, 'entityType=general')).status).toBe(401);
      expect((await up(w.viewer.token, 'a.pdf', 'application/pdf', PDF, 'entityType=general')).status).toBe(403);
      expect((await api.get('/api/v1/files', w.viewer.token)).status).toBe(200); // read-only is fine
    });

    it('stores a file under the caller\'s own tenant and attaches it to a record', async () => {
      const r = await up(at, 'Contract.pdf', 'application/pdf', PDF, `entityType=contact&entityId=${contact.id}`);
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ filename: 'Contract.pdf', mimetype: 'application/pdf', size: PDF.length, entityType: 'contact', entityId: contact.id });
      expect(r.body).not.toHaveProperty('key');
      expect(r.body).not.toHaveProperty('url');
      const [key] = [...store.objects.keys()];
      expect(key.startsWith(`${w.acme.id}/contact/${contact.id}/`)).toBe(true);
    });

    it('ignores a tenantId the client tries to supply', async () => {
      const before = store.objects.size;
      const r = await up(at, 'Sneaky.pdf', 'application/pdf', PDF, `entityType=general&tenantId=${w.other.id}`);
      expect(r.status).toBe(400); // unknown query property is rejected outright
      expect(store.objects.size).toBe(before);
    });

    it('will not attach to another tenant\'s record', async () => {
      expect((await up(ot, 'x.pdf', 'application/pdf', PDF, `entityType=contact&entityId=${contact.id}`)).status).toBe(404);
      expect((await up(at, 'x.pdf', 'application/pdf', PDF, `entityType=contact&entityId=${uuid0}`)).status).toBe(404);
    });

    it('rejects dangerous or mismatched files', async () => {
      const html = Buffer.from('<script>alert(1)</script>');
      expect((await up(at, 'page.html', 'text/html', html, 'entityType=general')).status).toBe(415);
      expect((await up(at, 'logo.svg', 'image/svg+xml', html, 'entityType=general')).status).toBe(415);
      expect((await up(at, 'run.exe', 'application/octet-stream', PDF, 'entityType=general')).status).toBe(415);
      expect((await up(at, 'doc.html', 'application/pdf', PDF, 'entityType=general')).status).toBe(415); // wrong extension
      expect((await up(at, 'fake.pdf', 'application/pdf', Buffer.from('not a pdf'), 'entityType=general')).status).toBe(415); // wrong content
      expect((await up(at, 'a.png', 'image/png', PNG, 'entityType=general')).status).toBe(201);
    });

    it('enforces the size limit', async () => {
      const big = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(10 * 1024 * 1024 + 10)]);
      const r = await up(at, 'big.pdf', 'application/pdf', big, 'entityType=general');
      expect([413, 400]).toContain(r.status);
    });

    it('cleans file names so paths and control characters cannot sneak in', () => {
      expect(safeFilename('../../etc/passwd')).toBe('passwd');
      expect(safeFilename('C:\\Users\\x\\report.pdf')).toBe('report.pdf');
      expect(safeFilename('we<ir>d:"name|?.txt')).toBe('weirdname.txt');
      expect(safeFilename('')).toBe('file');
      expect(safeFilename('a'.repeat(300) + '.pdf').length).toBeLessThanOrEqual(110);
    });

    it('says plainly when storage is not configured', async () => {
      store.configured = false;
      const r = await up(at, 'a.pdf', 'application/pdf', PDF, 'entityType=general');
      expect(r.status).toBe(503);
      expect((await api.get('/api/v1/files/status', at)).body.configured).toBe(false);
      store.configured = true;
    });
  });

  describe('using files', () => {
    let fileId: string;

    beforeAll(async () => {
      fileId = (await api.get(`/api/v1/files?entityType=contact&entityId=${contact.id}`, at)).body[0].id;
    });

    it('lists and filters, within the tenant only', async () => {
      expect((await api.get('/api/v1/files?search=contract', at)).body.map((f: any) => f.filename)).toEqual(['Contract.pdf']);
      expect((await api.get('/api/v1/files', ot)).body).toHaveLength(0);
      expect((await api.get('/api/v1/files?entityType=bogus', at)).status).toBe(400);
    });

    it('gives a short-lived download link as an attachment, and audits it', async () => {
      const r = await api.get(`/api/v1/files/${fileId}/download`, at);
      expect(r.body.url).toContain('exp=300');
      expect(r.body.url).toContain('name=Contract.pdf');
      expect((await api.get(`/api/v1/files/${fileId}/download`, ot)).status).toBe(404);
      expect((await api.get(`/api/v1/files/${uuid0}/download`, at)).status).toBe(404);
      expect((await api.get('/api/v1/audit/logs?action=file.downloaded', at)).body.total).toBe(1);
    });

    it('creates a share link with a bounded lifetime', async () => {
      const r = await api.post(`/api/v1/files/${fileId}/share`, at, { expiresInMinutes: 120 });
      expect(r.status).toBe(201);
      expect(r.body.url).toContain('exp=7200');
      expect(new Date(r.body.expiresAt).getTime()).toBeGreaterThan(Date.now() + 119 * 60_000);
      expect((await api.post(`/api/v1/files/${fileId}/share`, at, { expiresInMinutes: 1 })).status).toBe(400);
      expect((await api.post(`/api/v1/files/${fileId}/share`, at, { expiresInMinutes: 99999 })).status).toBe(400);
      expect((await api.post(`/api/v1/files/${fileId}/share`, w.viewer.token, {})).status).toBe(403);
      expect((await api.post(`/api/v1/files/${fileId}/share`, ot, {})).status).toBe(404);
    });

    it('refuses the old key-based routes that let anyone touch any tenant\'s objects', async () => {
      const key = [...store.objects.keys()][0];
      expect((await api.get(`/api/v1/files/signed-url/${encodeURIComponent(key)}`, ot)).status).toBe(404);
      expect((await api.delete(`/api/v1/files/${encodeURIComponent(key)}`, ot)).status).toBe(404);
      expect(store.objects.has(key)).toBe(true);
    });

    it('only the owning tenant (with write access) can delete, removing the object too', async () => {
      expect((await api.delete(`/api/v1/files/${fileId}`, ot)).status).toBe(404);
      expect((await api.delete(`/api/v1/files/${fileId}`, w.viewer.token)).status).toBe(403);
      const before = store.objects.size;
      expect((await api.delete(`/api/v1/files/${fileId}`, at)).status).toBe(200);
      expect(store.objects.size).toBe(before - 1);
      expect((await api.get(`/api/v1/files/${fileId}/download`, at)).status).toBe(404);
      const actions = (await api.get('/api/v1/audit/logs?action=file.&pageSize=50', at)).body.items.map((i: any) => i.action);
      for (const a of ['file.uploaded', 'file.downloaded', 'file.shared', 'file.deleted']) expect(actions).toContain(a);
    });
  });
});
