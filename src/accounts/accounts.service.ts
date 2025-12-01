import { Injectable } from '@nestjs/common';
import { AccountsRepository } from './accounts.repository';

@Injectable()
export class AccountsService {
  constructor(private readonly accountsRepository: AccountsRepository) {}

  async create(tenantId: string, data: any) {
    return this.accountsRepository.create(tenantId, data);
  }

  async findAll(tenantId: string) {
    return this.accountsRepository.findAll(tenantId);
  }

  async findOne(tenantId: string, id: string) {
    return this.accountsRepository.findOne(tenantId, id);
  }

  async update(tenantId: string, id: string, data: any) {
    return this.accountsRepository.update(tenantId, id, data);
  }

  async remove(tenantId: string, id: string) {
    return this.accountsRepository.delete(tenantId, id);
  }

  async findByIndustry(tenantId: string, industry: string) {
    return this.accountsRepository.findByIndustry(tenantId, industry);
  }

  async searchByName(tenantId: string, searchTerm: string) {
    return this.accountsRepository.searchByName(tenantId, searchTerm);
  }
}