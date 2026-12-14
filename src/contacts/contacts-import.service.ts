import { BadRequestException, Injectable, PayloadTooLargeException } from '@nestjs/common';
import { parse } from 'csv-parse/sync';
import { PrismaService } from '../prisma/prisma.service';

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 5000;

/** Header names people actually use, mapped to our fields. */
const ALIASES: Record<string, string[]> = {
  firstName: ['firstname', 'first name', 'first_name', 'given name', 'givenname', 'forename'],
  lastName: ['lastname', 'last name', 'last_name', 'surname', 'family name', 'familyname'],
  name: ['name', 'full name', 'fullname', 'contact name', 'contact'],
  email: ['email', 'e-mail', 'email address', 'e-mail address', 'emailaddress'],
  phone: ['phone', 'phone number', 'mobile', 'telephone', 'tel', 'phonenumber', 'cell'],
  company: ['company', 'organization', 'organisation', 'account', 'company name', 'employer'],
  jobTitle: ['jobtitle', 'job title', 'job_title', 'title', 'position', 'role'],
  leadSource: ['leadsource', 'lead source', 'lead_source', 'source'],
};
const FIELD_BY_HEADER = new Map<string, string>(Object.entries(ALIASES).flatMap(([field, names]) => names.map((n) => [n, field] as [string, string])));

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const PHONE = /^[0-9+()\-.\s]{3,30}$/;

export interface RowError { row: number; message: string }
export interface ImportResult {
  total: number;
  valid: number;
  duplicates: number;
  invalid: number;
  imported: number;
  dryRun: boolean;
  errors: RowError[];
  duplicateEmails: string[];
  unmappedColumns: string[];
}

interface Clean { firstName: string; lastName: string; email?: string; phone?: string; company?: string; jobTitle?: string; leadSource?: string }

@Injectable()
export class ContactsImportService {
  constructor(private readonly prisma: PrismaService) {}

  parse(buffer: Buffer): { rows: Record<string, string>[]; unmapped: string[] } {
    if (buffer.length > MAX_IMPORT_BYTES) throw new PayloadTooLargeException('Files can be up to 2 MB');
    const unmapped = new Set<string>();
    let rows: Record<string, string>[];
    try {
      rows = parse(buffer, {
        columns: (header: string[]) =>
          header.map((h) => {
            const field = FIELD_BY_HEADER.get(String(h).trim().toLowerCase().replace(/\s+/g, ' '));
            if (!field) unmapped.add(String(h).trim());
            return field ?? `__ignored_${String(h).trim()}`;
          }),
        bom: true, skip_empty_lines: true, trim: true, relax_column_count: true, max_record_size: 20_000,
      });
    } catch {
      throw new BadRequestException('That file could not be read as CSV. Check it is comma-separated with a header row.');
    }
    if (!rows.length) throw new BadRequestException('The file has no data rows');
    if (rows.length > MAX_IMPORT_ROWS) throw new BadRequestException(`Import up to ${MAX_IMPORT_ROWS} rows at a time`);
    const hasName = rows.some((r) => r.firstName || r.name);
    if (!hasName) throw new BadRequestException('Add a "First name" and "Last name" (or "Name") column');
    return { rows, unmapped: [...unmapped] };
  }

  private clean(raw: Record<string, string>): { value?: Clean; error?: string } {
    let { firstName, lastName } = raw;
    if ((!firstName || !lastName) && raw.name) {
      const parts = raw.name.trim().split(/\s+/);
      firstName = firstName || parts[0];
      lastName = lastName || parts.slice(1).join(' ');
    }
    if (!firstName || !lastName) return { error: 'First and last name are required' };
    if (firstName.length > 100 || lastName.length > 100) return { error: 'Names are limited to 100 characters' };
    const email = raw.email?.toLowerCase();
    if (email && (email.length > 254 || !EMAIL.test(email))) return { error: `"${raw.email}" is not a valid email address` };
    if (raw.phone && !PHONE.test(raw.phone)) return { error: `"${raw.phone}" is not a valid phone number` };
    for (const f of ['company', 'jobTitle', 'leadSource'] as const) {
      if (raw[f] && raw[f].length > 255) return { error: `${f} is too long` };
    }
    return { value: { firstName, lastName, email: email || undefined, phone: raw.phone || undefined, company: raw.company || undefined, jobTitle: raw.jobTitle || undefined, leadSource: raw.leadSource || undefined } };
  }

  async run(tenantId: string, buffer: Buffer, dryRun: boolean): Promise<ImportResult> {
    const { rows, unmapped } = this.parse(buffer);
    const existing = new Set(
      (await this.prisma.contact.findMany({ where: { tenantId, email: { not: null } }, select: { email: true } })).map((c) => c.email!.toLowerCase()),
    );
    const errors: RowError[] = [];
    const duplicateEmails: string[] = [];
    const toCreate: Clean[] = [];
    let invalid = 0;
    let duplicates = 0;
    const seen = new Set<string>();
    rows.forEach((raw, i) => {
      const { value, error } = this.clean(raw);
      if (!value) {
        invalid++;
        if (errors.length < 50) errors.push({ row: i + 2, message: error! }); // +2: header is row 1
        return;
      }
      if (value.email && (existing.has(value.email) || seen.has(value.email))) {
        duplicates++;
        if (duplicateEmails.length < 50) duplicateEmails.push(value.email);
        return;
      }
      if (value.email) seen.add(value.email);
      toCreate.push(value);
    });

    let imported = 0;
    if (!dryRun && toCreate.length) {
      await this.prisma.$transaction(async (tx) => {
        for (let i = 0; i < toCreate.length; i += 500) {
          const res = await tx.contact.createMany({ data: toCreate.slice(i, i + 500).map((c) => ({ ...c, tenantId })) });
          imported += res.count;
        }
      });
    }
    return { total: rows.length, valid: toCreate.length, duplicates, invalid, imported, dryRun, errors, duplicateEmails, unmappedColumns: unmapped };
  }
}
