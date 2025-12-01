import { Injectable } from '@nestjs/common';
import { Product } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaBaseRepository } from '../common/repositories/prisma-base.repository';

@Injectable()
export class ProductsRepository extends PrismaBaseRepository<Product> {
  constructor(prisma: PrismaService) {
    super(prisma, 'Product');
  }

  protected getModel() {
    return this.prisma.product;
  }

  /**
   * Find products by category
   */
  async findByCategory(tenantId: string, category: string): Promise<Product[]> {
    return this.findAll(tenantId, {
      where: { category },
    });
  }

  /**
   * Find active products
   */
  async findActive(tenantId: string): Promise<Product[]> {
    return this.findAll(tenantId, {
      where: { active: true },
    });
  }

  /**
   * Search products by name
   */
  async searchByName(tenantId: string, searchTerm: string): Promise<Product[]> {
    const model = this.getModel();
    return await model.findMany({
      where: {
        tenantId,
        name: { contains: searchTerm, mode: 'insensitive' },
      },
      orderBy: { createdAt: 'desc' },
    });
  }
}
