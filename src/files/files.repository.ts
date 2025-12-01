import { Injectable } from '@nestjs/common';
import { File } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaBaseRepository } from '../common/repositories/prisma-base.repository';

@Injectable()
export class FilesRepository extends PrismaBaseRepository<File> {
  constructor(prisma: PrismaService) {
    super(prisma, 'File');
  }

  protected getModel() {
    return this.prisma.file;
  }

  /**
   * Find files by entity
   */
  async findByEntity(
    tenantId: string,
    entityType: string,
    requestId: string,
  ): Promise<File[]> {
    return this.findAll(tenantId, {
      where: { entityType, requestId },
    });
  }

  /**
   * Find files by mimetype
   */
  async findByMimetype(tenantId: string, mimetype: string): Promise<File[]> {
    return this.findAll(tenantId, {
      where: { mimetype },
    });
  }
}
