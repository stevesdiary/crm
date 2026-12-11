import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { slugify } from '../common/utils';
import { KbArticleDto, UpdateKbArticleDto } from './kb.dto';

@Injectable()
export class KbService {
  constructor(private readonly prisma: PrismaService) {}

  list(tenantId: string, search?: string) {
    return this.prisma.kbArticle.findMany({
      where: { tenantId, ...(search ? { OR: [{ title: { contains: search, mode: 'insensitive' } }, { body: { contains: search, mode: 'insensitive' } }] } : {}) },
      orderBy: { updatedAt: 'desc' }, take: 500,
    });
  }

  async get(tenantId: string, id: string) {
    const a = await this.prisma.kbArticle.findFirst({ where: { id, tenantId } });
    if (!a) throw new NotFoundException('Article not found');
    return a;
  }

  async create(tenantId: string, dto: KbArticleDto) {
    const base = slugify(dto.title);
    for (let i = 0; i < 6; i++) {
      try {
        return await this.prisma.kbArticle.create({ data: { tenantId, title: dto.title, body: dto.body, category: dto.category, published: !!dto.published, slug: i ? `${base}-${i + 1}` : base } });
      } catch (e: any) { if (e?.code !== 'P2002') throw e; }
    }
    throw new ConflictException('Could not create a unique slug');
  }

  async update(tenantId: string, id: string, dto: UpdateKbArticleDto) { await this.get(tenantId, id); return this.prisma.kbArticle.update({ where: { id }, data: dto }); }
  async remove(tenantId: string, id: string) { await this.get(tenantId, id); await this.prisma.kbArticle.delete({ where: { id } }); return { deleted: true }; }
}
