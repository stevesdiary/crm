import { Injectable } from '@nestjs/common';
import { Contact } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaBaseRepository } from '../common/repositories/prisma-base.repository';

@Injectable()
export class ContactsRepository extends PrismaBaseRepository<Contact> {
  constructor(prisma: PrismaService) {
    super(prisma, 'Contact');
  }

  protected getModel() {
    return this.prisma.contact;
  }

  /**
   * Find contact by email
   */
  async findByEmail(tenantId: string, email: string): Promise<Contact | null> {
    const model = this.getModel();
    return await model.findFirst({
      where: { email, tenantId },
    });
  }

  /**
   * Find contacts by company
   */
  async findByCompany(tenantId: string, company: string): Promise<Contact[]> {
    return this.findAll(tenantId, {
      where: { company },
    });
  }

  /**
   * Search contacts by name
   */
  async searchByName(tenantId: string, searchTerm: string): Promise<Contact[]> {
    const model = this.getModel();
    return await model.findMany({
      where: {
        tenantId,
        OR: [
          { firstName: { contains: searchTerm, mode: 'insensitive' } },
          { lastName: { contains: searchTerm, mode: 'insensitive' } },
        ],
      },
      orderBy: { createdAt: 'desc' },
    });
  }
}
