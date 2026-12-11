import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateSmartListDto, FilterDto, UpdateSmartListDto } from './sales-intel.dto';

const STRING_FIELDS = ['firstName', 'lastName', 'email', 'phone', 'company', 'jobTitle', 'leadSource'];
const FIELDS: Record<'contact' | 'lead', { string: string[]; number: string[] }> = {
  contact: { string: STRING_FIELDS, number: [] },
  lead: { string: [...STRING_FIELDS, 'status', 'assignedTo'], number: ['score'] },
};

@Injectable()
export class SmartListsService {
  constructor(private readonly prisma: PrismaService) {}

  list(tenantId: string, entityType?: string) {
    return this.prisma.smartList.findMany({
      where: { tenantId, ...(entityType ? { entityType } : {}) },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(tenantId: string, userId: string, dto: CreateSmartListDto) {
    this.buildWhere(dto.entityType, dto.filters); // validate eagerly
    return this.prisma.smartList.create({
      data: { tenantId, name: dto.name, entityType: dto.entityType, filters: dto.filters as any, createdBy: userId },
    });
  }

  async update(tenantId: string, id: string, dto: UpdateSmartListDto) {
    const existing = await this.get(tenantId, id);
    if (dto.filters) this.buildWhere(existing.entityType as any, dto.filters);
    return this.prisma.smartList.update({
      where: { id },
      data: { ...(dto.name ? { name: dto.name } : {}), ...(dto.filters ? { filters: dto.filters as any } : {}) },
    });
  }

  async remove(tenantId: string, id: string) {
    await this.get(tenantId, id);
    await this.prisma.smartList.delete({ where: { id } });
    return { deleted: true };
  }

  async get(tenantId: string, id: string) {
    const list = await this.prisma.smartList.findFirst({ where: { id, tenantId } });
    if (!list) throw new NotFoundException('Smart list not found');
    return list;
  }

  async results(tenantId: string, id: string, take = 200) {
    const list = await this.get(tenantId, id);
    return this.evaluate(tenantId, list.entityType as 'contact' | 'lead', list.filters as unknown as FilterDto[], take);
  }

  /** Live evaluation, also used by marketing to resolve campaign audiences. */
  async evaluate(tenantId: string, entityType: 'contact' | 'lead', filters: FilterDto[], take = 200) {
    const where = { tenantId, AND: this.buildWhere(entityType, filters) };
    const model: any = entityType === 'contact' ? this.prisma.contact : this.prisma.lead;
    const [count, rows] = await Promise.all([
      model.count({ where }),
      model.findMany({ where, take: Math.min(take, 5000), orderBy: { createdAt: 'desc' } }),
    ]);
    return { entityType, count, rows };
  }

  private buildWhere(entityType: 'contact' | 'lead', filters: FilterDto[]) {
    const allowed = FIELDS[entityType];
    return filters.map((f) => {
      const isNum = allowed.number.includes(f.field);
      if (!isNum && !allowed.string.includes(f.field)) {
        throw new BadRequestException(`Field "${f.field}" cannot be filtered on ${entityType}s`);
      }
      const v = f.value;
      switch (f.op) {
        case 'is_empty': return { OR: [{ [f.field]: null }, ...(isNum ? [] : [{ [f.field]: '' }])] };
        case 'not_empty': return { NOT: { OR: [{ [f.field]: null }, ...(isNum ? [] : [{ [f.field]: '' }])] } };
        case 'in': {
          if (!Array.isArray(v) || v.length === 0) throw new BadRequestException(`"in" needs a list of values`);
          return { [f.field]: { in: isNum ? v.map(Number) : v.map(String) } };
        }
        case 'contains':
          if (isNum) throw new BadRequestException(`"contains" is not valid for ${f.field}`);
          return { [f.field]: { contains: String(v ?? ''), mode: 'insensitive' } };
        case 'eq': return { [f.field]: isNum ? this.toNumber(v) : { equals: String(v ?? ''), mode: 'insensitive' } };
        case 'neq': return { NOT: { [f.field]: isNum ? this.toNumber(v) : { equals: String(v ?? ''), mode: 'insensitive' } } };
        default: {
          if (!isNum) throw new BadRequestException(`"${f.op}" is only valid for numeric fields`);
          return { [f.field]: { [f.op]: this.toNumber(v) } };
        }
      }
    });
  }

  private toNumber(v: unknown): number {
    const n = Number(v);
    if (Number.isNaN(n)) throw new BadRequestException('Numeric value required');
    return n;
  }
}
