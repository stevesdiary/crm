import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ActivitiesService {
  constructor(private prisma: PrismaService) {}

  async create(tenantId: string, data: any) {
    return this.prisma.activity.create({
      data: { ...data, tenantId },
    });
  }

  async findAll(tenantId: string, entityType?: string, entityId?: string) {
    return this.prisma.activity.findMany({
      where: { 
        tenantId,
        ...(entityType && { entityType }),
        ...(entityId && { entityId }),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(tenantId: string, id: string) {
    return this.prisma.activity.findFirst({
      where: { id, tenantId },
    });
  }
}