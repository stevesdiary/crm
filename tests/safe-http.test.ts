import http from 'node:http';
import { AddressInfo } from 'node:net';
import { assertWebhookUrl, isPrivateAddress, postJson } from '../src/webhooks/safe-http';

describe('webhook SSRF guard', () => {
  beforeEach(() => {
    delete process.env.WEBHOOKS_ALLOW_PRIVATE_NETWORKS;
  });

  describe('isPrivateAddress', () => {
    it.each([
      '0.0.0.0', '10.1.2.3', '100.64.0.1', '127.0.0.1', '127.8.8.8', '169.254.169.254', '172.16.0.1', '172.31.255.255',
      '192.168.1.1', '198.18.0.1', '224.0.0.1', '255.255.255.255', '::', '::1', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'ff02::1',
      '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a00:1', '::127.0.0.1', '2001:db8::1',
    ])('blocks %s', (ip) => expect(isPrivateAddress(ip)).toBe(true));

    it.each(['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.15.0.1', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'])(
      'allows %s',
      (ip) => expect(isPrivateAddress(ip)).toBe(false),
    );

    it('treats anything that is not an IP as unsafe', () => expect(isPrivateAddress('not-an-ip')).toBe(true));
  });

  describe('assertWebhookUrl', () => {
    it.each([
      ['plain http', 'http://93.184.216.34/hook'],
      ['loopback', 'https://127.0.0.1/hook'],
      ['cloud metadata', 'https://169.254.169.254/latest/meta-data'],
      ['private range', 'https://10.0.0.5/hook'],
      ['decimal-encoded loopback', 'https://2130706433/hook'],
      ['hex-encoded loopback', 'https://0x7f000001/hook'],
      ['IPv6 loopback', 'https://[::1]/hook'],
      ['IPv4-mapped IPv6', 'https://[::ffff:7f00:1]/hook'],
      ['localhost', 'https://localhost/hook'],
      ['.internal name', 'https://db.internal/hook'],
      ['credentials in the URL', 'https://user:pass@93.184.216.34/hook'],
      ['non-standard port', 'https://93.184.216.34:22/hook'],
      ['other scheme', 'ftp://93.184.216.34/hook'],
      ['not a URL', 'nonsense'],
    ])('rejects %s', async (_n, url) => {
      await expect(assertWebhookUrl(url)).rejects.toThrow();
    });

    it('accepts a public https address, with the default or 8443 port', async () => {
      await expect(assertWebhookUrl('https://93.184.216.34/hook')).resolves.toBeInstanceOf(URL);
      await expect(assertWebhookUrl('https://93.184.216.34:8443/hook')).resolves.toBeInstanceOf(URL);
    });

    it('can be relaxed for local development only through the explicit flag', async () => {
      process.env.WEBHOOKS_ALLOW_PRIVATE_NETWORKS = 'true';
      await expect(assertWebhookUrl('http://127.0.0.1:4000/hook')).resolves.toBeInstanceOf(URL);
    });
  });

  describe('connecting', () => {
    let server: http.Server;
    let hits = 0;
    let port = 0;
    beforeAll(async () => {
      server = http.createServer((_req, res) => {
        hits++;
        res.statusCode = 204;
        res.end();
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      port = (server.address() as AddressInfo).port;
    });
    afterAll(() => new Promise<void>((r) => server.close(() => r())));

    it('refuses to connect to a literal private address', async () => {
      await expect(postJson(`http://127.0.0.1:${port}/`, '{}', {})).rejects.toThrow(/Blocked/);
      expect(hits).toBe(0);
    });

    it('refuses a host NAME that resolves to a private address (DNS rebinding)', async () => {
      await expect(postJson(`http://localhost:${port}/`, '{}', {})).rejects.toThrow(/Blocked/);
      expect(hits).toBe(0);
    });

    it('connects when private networks are explicitly allowed', async () => {
      process.env.WEBHOOKS_ALLOW_PRIVATE_NETWORKS = 'true';
      const r = await postJson(`http://127.0.0.1:${port}/`, '{}', {});
      expect(r.status).toBe(204);
      expect(hits).toBe(1);
    });

    it('does not follow redirects', async () => {
      process.env.WEBHOOKS_ALLOW_PRIVATE_NETWORKS = 'true';
      const redirector = http.createServer((_q, res) => {
        res.statusCode = 302;
        res.setHeader('Location', `http://127.0.0.1:${port}/followed`);
        res.end();
      });
      await new Promise<void>((r) => redirector.listen(0, '127.0.0.1', r));
      const before = hits;
      const r = await postJson(`http://127.0.0.1:${(redirector.address() as AddressInfo).port}/`, '{}', {});
      expect(r.status).toBe(302);
      expect(hits).toBe(before);
      await new Promise<void>((res) => redirector.close(() => res()));
    });
  });
});
