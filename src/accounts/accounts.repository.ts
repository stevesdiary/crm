import { Injectable } from '@nestjs/common';
import { Account } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaBaseRepository } from '../common/repositories/prisma-base.repository';

@Injectable()
export class AccountsRepository extends PrismaBaseRepository<Account> {
  constructor(prisma: PrismaService) {
    super(prisma, 'Account');
  }

  protected getModel() {
    return this.prisma.account;
  }

  /**
   * Find accounts by industry
   */
  async findByIndustry(tenantId: string, industry: string): Promise<Account[]> {
    return this.findAll(tenantId, {
      where: { industry },
    });
  }

  /**
   * Search accounts by name
   */
  async searchByName(tenantId: string, searchTerm: string): Promise<Account[]> {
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
