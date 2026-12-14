import { BadRequestException, Injectable, NotFoundException, PayloadTooLargeException, ServiceUnavailableException, UnsupportedMediaTypeException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { basename, extname } from 'node:path';
import { PrismaService } from '../prisma/prisma.service';
import { ObjectStorage } from './object-storage';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const ENTITY_TYPES = ['general', 'contact', 'lead', 'opportunity', 'ticket', 'account', 'quote'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

/** Declared type → allowed extensions. Anything that could run script in a browser (html, svg, js) is excluded. */
const ALLOWED: Record<string, string[]> = {
  'application/pdf': ['.pdf'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/gif': ['.gif'],
  'image/webp': ['.webp'],
  'text/plain': ['.txt', '.log'],
  'text/csv': ['.csv'],
  'application/msword': ['.doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/vnd.ms-excel': ['.xls'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/vnd.ms-powerpoint': ['.ppt'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
};
const MAGIC: Record<string, number[]> = {
  'application/pdf': [0x25, 0x50, 0x44, 0x46], // %PDF
  'image/png': [0x89, 0x50, 0x4e, 0x47],
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/gif': [0x47, 0x49, 0x46, 0x38],
};
const ENTITY_TABLE: Record<Exclude<EntityType, 'general'>, 'contact' | 'lead' | 'opportunity' | 'ticket' | 'account' | 'quote'> = {
  contact: 'contact', lead: 'lead', opportunity: 'opportunity', ticket: 'ticket', account: 'account', quote: 'quote',
};

/** Strips paths and control characters; keeps names readable and short. */
export function safeFilename(name: string): string {
  // eslint-disable-next-line no-control-regex -- stripping control characters is the point
  const base = basename(String(name).replace(/\\/g, '/')).replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').trim();
  const ext = extname(base).slice(0, 10);
  const stem = base.slice(0, base.length - ext.length).slice(0, 100).trim() || 'file';
  return `${stem}${ext}`;
}

const view = (f: { id: string; filename: string; mimetype: string; size: number; entityType: string; requestId: string; createdAt: Date }) => ({
  id: f.id, filename: f.filename, mimetype: f.mimetype, size: f.size, entityType: f.entityType, entityId: f.requestId, createdAt: f.createdAt,
});

@Injectable()
export class FilesService {
  constructor(private readonly prisma: PrismaService, private readonly storage: ObjectStorage) {}

  status() {
    return { configured: this.storage.isConfigured(), maxBytes: MAX_FILE_BYTES, allowedTypes: Object.keys(ALLOWED) };
  }

  private assertConfigured() {
    if (!this.storage.isConfigured()) throw new ServiceUnavailableException('File storage is not configured on this server');
  }

  private async assertEntity(tenantId: string, entityType: EntityType, entityId: string) {
    if (entityType === 'general') {
      if (entityId !== 'general') throw new BadRequestException('General files have no entity id');
      return;
    }
    const model = (this.prisma as any)[ENTITY_TABLE[entityType]];
    const found = await model.findFirst({ where: { id: entityId, tenantId }, select: { id: true } });
    if (!found) throw new NotFoundException(`${entityType} not found`);
  }

  async upload(tenantId: string, file: { originalname: string; mimetype: string; size: number; buffer: Buffer } | undefined, entityType: EntityType, entityId: string) {
    this.assertConfigured();
    if (!file) throw new BadRequestException('Choose a file to upload');
    if (file.size > MAX_FILE_BYTES) throw new PayloadTooLargeException(`Files can be up to ${MAX_FILE_BYTES / 1024 / 1024} MB`);
    const filename = safeFilename(file.originalname);
    const exts = ALLOWED[file.mimetype];
    if (!exts) throw new UnsupportedMediaTypeException('That file type is not allowed');
    if (!exts.includes(extname(filename).toLowerCase())) throw new UnsupportedMediaTypeException('The file extension does not match its type');
    const magic = MAGIC[file.mimetype];
    if (magic && !magic.every((b, i) => file.buffer[i] === b)) throw new UnsupportedMediaTypeException('The file content does not match its type');

    await this.assertEntity(tenantId, entityType, entityId);
    const key = `${tenantId}/${entityType}/${entityId}/${randomUUID()}-${filename}`;
    await this.storage.put(key, file.buffer, file.mimetype);
    const row = await this.prisma.file.create({
      data: { tenantId, filename, mimetype: file.mimetype, size: file.size, url: '', key, requestId: entityId, entityType },
    });
    return view(row);
  }

  async list(tenantId: string, q: { entityType?: string; entityId?: string; search?: string }) {
    const rows = await this.prisma.file.findMany({
      where: {
        tenantId,
        ...(q.entityType ? { entityType: q.entityType } : {}),
        ...(q.entityId ? { requestId: q.entityId } : {}),
        ...(q.search ? { filename: { contains: q.search, mode: 'insensitive' } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map(view);
  }

  private async mine(tenantId: string, id: string) {
    const f = await this.prisma.file.findFirst({ where: { id, tenantId } });
    if (!f) throw new NotFoundException('File not found');
    return f;
  }

  async link(tenantId: string, id: string, expiresInSeconds: number) {
    this.assertConfigured();
    const f = await this.mine(tenantId, id);
    const url = await this.storage.signedDownloadUrl(f.key, f.filename, expiresInSeconds);
    return { url, expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(), file: view(f) };
  }

  async remove(tenantId: string, id: string) {
    const f = await this.mine(tenantId, id);
    if (this.storage.isConfigured()) await this.storage.remove(f.key);
    await this.prisma.file.delete({ where: { id: f.id } });
    return { deleted: true, filename: f.filename };
  }
}
