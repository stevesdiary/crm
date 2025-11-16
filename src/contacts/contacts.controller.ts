import { Controller, Get, Post, Body, Param, Patch, Delete, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { ContactsService } from './contacts.service';
import { CreateContactDto } from '../common/dto/create-contact.dto';

@Controller('contacts')
@UseGuards(JwtAuthGuard, TenantGuard)
export class ContactsController {
  constructor(private contactsService: ContactsService) {}

  @Post()
  create(@Request() req: any, @Body() createDto: CreateContactDto) {
    return this.contactsService.create(req.tenantId, createDto);
  }

  @Get()
  findAll(@Request() req: any) {
    return this.contactsService.findAll(req.tenantId);
  }

  @Get(':id')
  findOne(@Request() req: any, @Param('id') id: string) {
    return this.contactsService.findOne(req.tenantId, id);
  }

  @Patch(':id')
  update(@Request() req: any, @Param('id') id: string, @Body() updateDto: Partial<CreateContactDto>) {
    return this.contactsService.update(req.tenantId, id, updateDto);
  }

  @Delete(':id')
  remove(@Request() req: any, @Param('id') id: string) {
    return this.contactsService.remove(req.tenantId, id);
  }
}