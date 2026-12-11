import * as bcryptjs from 'bcryptjs';
import { LeadScoringService } from '../src/sales-intel/lead-scoring.service';
import { SlaService } from '../src/tickets/sla.service';
import { DEFAULT_ROLES, permissionMatches } from '../src/common/permissions';
import { escapeHtml, mergeTokens, round2, slugify } from '../src/common/utils';
import { hashPassword, verifyPassword } from '../src/common/password';
import { decryptJson, encryptJson } from '../src/integrations/crypto.util';

describe('password hashing', () => {
  it('hashes with argon2id and verifies', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'correct horse battery')).toEqual({ valid: true, needsRehash: false });
    expect((await verifyPassword(hash, 'wrong')).valid).toBe(false);
  });

  it('still accepts legacy bcrypt hashes and asks for an upgrade', async () => {
    const legacy = await bcryptjs.hash('old-password', 10);
    expect(await verifyPassword(legacy, 'old-password')).toEqual({ valid: true, needsRehash: true });
    expect((await verifyPassword(legacy, 'nope')).valid).toBe(false);
  });

  it('treats malformed hashes as invalid instead of throwing', async () => {
    expect(await verifyPassword('not-a-hash', 'x')).toEqual({ valid: false, needsRehash: false });
  });
});

describe('integration credential encryption (AES-256-GCM)', () => {
  const original = process.env.INTEGRATION_ENCRYPTION_KEY;
  beforeAll(() => { process.env.INTEGRATION_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64'); });
  afterAll(() => { process.env.INTEGRATION_ENCRYPTION_KEY = original; });

  it('round-trips and never stores plaintext', () => {
    const payload = encryptJson({ webhookUrl: 'https://hooks.slack.com/services/T/B/SECRET' });
    expect(payload.startsWith('v1.')).toBe(true);
    expect(payload).not.toContain('SECRET');
    expect(decryptJson<{ webhookUrl: string }>(payload).webhookUrl).toContain('SECRET');
  });

  it('uses a fresh nonce each time', () => {
    expect(encryptJson({ a: 1 })).not.toEqual(encryptJson({ a: 1 }));
  });

  it('detects tampering', () => {
    const [v, iv, tag, data] = encryptJson({ a: 1 }).split('.');
    const flipped = Buffer.from(data, 'base64'); flipped[0] ^= 1;
    expect(() => decryptJson([v, iv, tag, flipped.toString('base64')].join('.'))).toThrow();
  });

  it('refuses to run without a valid key', () => {
    process.env.INTEGRATION_ENCRYPTION_KEY = 'too-short';
    expect(() => encryptJson({})).toThrow(/INTEGRATION_ENCRYPTION_KEY/);
    process.env.INTEGRATION_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  });
});

describe('permissions', () => {
  it('matches exact, wildcard and resource-level grants', () => {
    expect(permissionMatches(['*'], 'quotes:write')).toBe(true);
    expect(permissionMatches(['quotes:read'], 'quotes:write')).toBe(false);
    expect(permissionMatches(['quotes:*'], 'quotes:write')).toBe(true);
    expect(permissionMatches([], 'quotes:read')).toBe(false);
  });

  it('keeps viewers read-only and sensitive areas admin-only', () => {
    const viewer = DEFAULT_ROLES.viewer.permissions;
    expect(viewer.some((p) => p.endsWith(':write'))).toBe(false);
    expect(viewer).not.toContain('roles:read');
    expect(DEFAULT_ROLES.manager.permissions).not.toContain('roles:write');
    expect(DEFAULT_ROLES.sales.permissions).not.toContain('integrations:write');
  });
});

describe('lead scoring', () => {
  const svc = new LeadScoringService({} as any);
  const base = { email: 'a@b.com', phone: '1', company: 'Acme', jobTitle: 'Chief Architect', leadSource: 'referral', status: 'new', createdAt: new Date() };

  it('explains every point and clamps to 0-100', () => {
    const { score, factors } = svc.compute(base, 0, null);
    expect(score).toBe(70); // 10 email + 5 phone + 10 company + 20 senior + 20 referral + 5 new
    expect(factors.reduce((a, f) => a + f.points, 0)).toBe(70);
    expect(svc.compute({ ...base, status: 'qualified' }, 10, new Date()).score).toBe(100);
    expect(svc.compute({ email: null, phone: null, company: null, jobTitle: null, leadSource: null, status: 'unqualified', createdAt: new Date(Date.now() - 90 * 864e5) }, 0, null).score).toBe(0);
  });
});

describe('SLA state', () => {
  const sla = new SlaService({} as any);
  const now = new Date('2026-01-01T12:00:00Z');
  const mins = (m: number) => new Date(now.getTime() + m * 60_000);
  const t = (o: object) => ({ status: 'open', firstResponseDueAt: null, resolutionDueAt: null, firstRespondedAt: null, resolvedAt: null, ...o });

  it('reports ok, breached and met', () => {
    expect(sla.state(t({}), now).state).toBe('none');
    expect(sla.state(t({ firstResponseDueAt: mins(300), resolutionDueAt: mins(900) }), now).state).toBe('ok');
    expect(sla.state(t({ firstResponseDueAt: mins(-5), resolutionDueAt: mins(900) }), now).firstResponse).toBe('breached');
    expect(sla.state(t({ firstResponseDueAt: mins(-5), firstRespondedAt: mins(-10), resolutionDueAt: mins(900) }), now).firstResponse).toBe('met');
    expect(sla.state(t({ status: 'resolved', resolutionDueAt: mins(-60), resolvedAt: mins(-120) }), now).resolution).toBe('met');
  });
});

describe('helpers', () => {
  it('merges tokens and escapes injected values', () => {
    expect(mergeTokens('Hi {{ firstName }} {{missing}}!', { firstName: 'Ada' })).toBe('Hi Ada !');
    expect(mergeTokens('<p>{{n}}</p>', { n: '<script>alert(1)</script>' }, true)).toBe('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
    expect(escapeHtml(`"&'`)).toBe('&quot;&amp;&#39;');
  });
  it('rounds money and builds slugs', () => {
    expect(round2(1.005 + 0.0000001)).toBe(1.01);
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(slugify('Spring Promo 2026!')).toBe('spring-promo-2026');
  });
});
