import { Injectable, NotFoundException, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { IBaseRepository } from './base.repository';

/**
 * Abstract Base Repository Implementation using Prisma
 * 
 * Provides common database operations for all entities.
 * Automatically handles tenant isolation and error handling.
 */
/** Fields a caller must never be able to set through create or update. */
const PROTECTED = ['id', 'tenantId', 'createdAt', 'updatedAt'] as const;
function stripProtected<T>(data: Partial<T>): Partial<T> {
  const copy: Record<string, unknown> = { ...(data as Record<string, unknown>) };
  for (const k of PROTECTED) delete copy[k];
  return copy as Partial<T>;
}

@Injectable()
export abstract class PrismaBaseRepository<T> implements IBaseRepository<T> {
  protected readonly logger: Logger;

  constructor(
    protected readonly prisma: PrismaService,
    protected readonly modelName: string,
  ) {
    this.logger = new Logger(`${modelName}Repository`);
  }

  /**
   * Get the Prisma delegate for the model
   * This must be implemented by each concrete repository
   */
  protected abstract getModel(): any;

  /**
   * Create a new entity
   */
  async create(tenantId: string, data: Partial<T>): Promise<T> {
    try {
      this.logger.debug(`Creating ${this.modelName} for tenant ${tenantId}`);
      
      const model = this.getModel();
      return await model.create({
        data: { ...stripProtected(data), tenantId },
      });
    } catch (error) {
      this.logger.error(`Error creating ${this.modelName}:`, error);
      throw error;
    }
  }

  /**
   * Find all entities with optional filtering, pagination, and sorting
   */
  async findAll(
    tenantId: string,
    options?: {
      skip?: number;
      take?: number;
      orderBy?: Record<string, 'asc' | 'desc'>;
      where?: Record<string, any>;
    },
  ): Promise<T[]> {
    try {
      this.logger.debug(`Finding all ${this.modelName} for tenant ${tenantId}`);
      
      const model = this.getModel();
      const { skip, take, orderBy, where = {} } = options || {};

      return await model.findMany({
        where: { ...where, tenantId },
        skip,
        take,
        orderBy: orderBy || { createdAt: 'desc' },
      });
    } catch (error) {
      this.logger.error(`Error finding ${this.modelName}:`, error);
      throw error;
    }
  }

  /**
   * Find a single entity by ID
   */
  async findOne(tenantId: string, id: string): Promise<T | null> {
    try {
      this.logger.debug(`Finding ${this.modelName} ${id} for tenant ${tenantId}`);
      
      const model = this.getModel();
      return await model.findFirst({
        where: { id, tenantId },
      });
    } catch (error) {
      this.logger.error(`Error finding ${this.modelName}:`, error);
      throw error;
    }
  }

  /**
   * Update an entity
   */
  async update(tenantId: string, id: string, data: Partial<T>): Promise<T> {
    try {
      this.logger.debug(`Updating ${this.modelName} ${id} for tenant ${tenantId}`);
      
      // First verify the entity exists and belongs to the tenant
      const existing = await this.findOne(tenantId, id);
      if (!existing) {
        throw new NotFoundException(`${this.modelName} with ID ${id} not found`);
      }

      const model = this.getModel();
      return await model.update({
        where: { id },
        data: stripProtected(data),
      });
    } catch (error) {
      this.logger.error(`Error updating ${this.modelName}:`, error);
      throw error;
    }
  }

  /**
   * Delete an entity
   */
  async delete(tenantId: string, id: string): Promise<T> {
    try {
      this.logger.debug(`Deleting ${this.modelName} ${id} for tenant ${tenantId}`);
      
      // First verify the entity exists and belongs to the tenant
      const existing = await this.findOne(tenantId, id);
      if (!existing) {
        throw new NotFoundException(`${this.modelName} with ID ${id} not found`);
      }

      const model = this.getModel();
      return await model.delete({
        where: { id },
      });
    } catch (error) {
      this.logger.error(`Error deleting ${this.modelName}:`, error);
      throw error;
    }
  }

  /**
   * Count entities with optional filtering
   */
  async count(tenantId: string, where?: Record<string, any>): Promise<number> {
    try {
      this.logger.debug(`Counting ${this.modelName} for tenant ${tenantId}`);
      
      const model = this.getModel();
      return await model.count({
        where: { ...where, tenantId },
      });
    } catch (error) {
      this.logger.error(`Error counting ${this.modelName}:`, error);
      throw error;
    }
  }

  /**
   * Check if an entity exists
   */
  async exists(tenantId: string, id: string): Promise<boolean> {
    const entity = await this.findOne(tenantId, id);
    return entity !== null;
  }
}
