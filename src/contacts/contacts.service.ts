import { Injectable } from '@nestjs/common';
import { ContactsRepository } from './contacts.repository';

@Injectable()
export class ContactsService {
  constructor(private readonly contactsRepository: ContactsRepository) {}

  async create(tenantId: string, data: any) {
    return this.contactsRepository.create(tenantId, data);
  }

  async findAll(tenantId: string) {
    return this.contactsRepository.findAll(tenantId);
  }

  async findOne(tenantId: string, id: string) {
    return this.contactsRepository.findOne(tenantId, id);
  }

  async update(tenantId: string, id: string, data: any) {
    return this.contactsRepository.update(tenantId, id, data);
  }

  async remove(tenantId: string, id: string) {
    return this.contactsRepository.delete(tenantId, id);
  }

  async findByEmail(tenantId: string, email: string) {
    return this.contactsRepository.findByEmail(tenantId, email);
  }

  async findByCompany(tenantId: string, company: string) {
    return this.contactsRepository.findByCompany(tenantId, company);
  }

  async searchByName(tenantId: string, searchTerm: string) {
    return this.contactsRepository.searchByName(tenantId, searchTerm);
  }
}