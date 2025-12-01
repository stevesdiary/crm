import { Injectable } from '@nestjs/common';
import { ProductsRepository } from './products.repository';

@Injectable()
export class ProductsService {
  constructor(private readonly productsRepository: ProductsRepository) {}

  async create(tenantId: string, data: any) {
    return this.productsRepository.create(tenantId, data);
  }

  async findAll(tenantId: string, active?: boolean) {
    if (active !== undefined) {
      return active
        ? this.productsRepository.findActive(tenantId)
        : this.productsRepository.findAll(tenantId, { where: { active: false } });
    }
    return this.productsRepository.findAll(tenantId);
  }

  async findOne(tenantId: string, id: string) {
    return this.productsRepository.findOne(tenantId, id);
  }

  async update(tenantId: string, id: string, data: any) {
    return this.productsRepository.update(tenantId, id, data);
  }

  async remove(tenantId: string, id: string) {
    // Soft delete by setting active to false
    return this.productsRepository.update(tenantId, id, { active: false });
  }

  async findByCategory(tenantId: string, category: string) {
    return this.productsRepository.findByCategory(tenantId, category);
  }

  async searchByName(tenantId: string, searchTerm: string) {
    return this.productsRepository.searchByName(tenantId, searchTerm);
  }
}