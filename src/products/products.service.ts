import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ProductsService {
  constructor(private prisma: PrismaService) {}

  async create(tenantId: string, data: any) {
    return this.prisma.product.create({
      data: { ...data, tenantId },
    });
  }

  async findAll(tenantId: string, active?: boolean) {
    return this.prisma.product.findMany({
      where: { 
        tenantId,
        ...(active !== undefined && { active }),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(tenantId: string, id: string) {
    return this.prisma.product.findFirst({
      where: { id, tenantId },
    });
  }

  async update(tenantId: string, id: string, data: any) {
    return this.prisma.product.updateMany({
      where: { id, tenantId },
      data,
    });
  }

  async remove(tenantId: string, id: string) {
    return this.prisma.product.updateMany({
      where: { id, tenantId },
      data: { active: false },
    });
  }
}