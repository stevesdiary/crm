import { ConflictException } from '@nestjs/common';

export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'item';
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Allocates a human-readable per-tenant number such as Q-2026-0007.
 * Relies on a unique (tenantId, number) constraint and retries on collision.
 */
export async function createWithNumber<T>(
  prefix: string,
  count: () => Promise<number>,
  create: (number: string) => Promise<T>,
  attempts = 5,
): Promise<T> {
  const year = new Date().getFullYear();
  const base = await count();
  for (let i = 0; i < attempts; i++) {
    const number = `${prefix}-${year}-${String(base + 1 + i).padStart(4, '0')}`;
    try {
      return await create(number);
    } catch (e: any) {
      if (e?.code === 'P2002') continue;
      throw e;
    }
  }
  throw new ConflictException('Could not allocate a document number, please retry');
}

export const daysBetween = (a: Date, b: Date): number => (b.getTime() - a.getTime()) / 86_400_000;

/** Replace {{token}} with values; unknown tokens become empty. Values are optionally HTML-escaped. */
export function mergeTokens(template: string, values: Record<string, unknown>, escape = false): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key) => {
    const v = values[key];
    if (v === undefined || v === null) return '';
    return escape ? escapeHtml(v) : String(v);
  });
}

/** When true, nothing leaves the building: email/SMS "sends" are recorded as delivered without contacting a provider. */
export const isOutboundDryRun = (): boolean =>
  process.env.OUTBOUND_DRY_RUN === 'true' || process.env.CAMPAIGN_DRY_RUN === 'true';
