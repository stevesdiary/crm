import { Controller, Get, Post, Body, Param, Patch, Delete, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { ContactsService } from './contacts.service';
import { CreateContactDto, UpdateContactDto } from '../common/dto/create-contact.dto';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';

@Controller('contacts')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class ContactsController {
  constructor(private contactsService: ContactsService) {}

  @Post() @RequirePermissions('contacts:write')
  create(@Request() req: any, @Body() createDto: CreateContactDto) {
    return this.contactsService.create(req.tenantId, createDto);
  }

  @Get() @RequirePermissions('contacts:read')
  findAll(@Request() req: any) {
    return this.contactsService.findAll(req.tenantId);
  }

  @Get(':id') @RequirePermissions('contacts:read')
  findOne(@Request() req: any, @Param('id') id: string) {
    return this.contactsService.findOne(req.tenantId, id);
  }

  @Patch(':id') @RequirePermissions('contacts:write')
  update(@Request() req: any, @Param('id') id: string, @Body() updateDto: UpdateContactDto) {
    return this.contactsService.update(req.tenantId, id, updateDto);
  }

  @Delete(':id') @RequirePermissions('contacts:write')
  remove(@Request() req: any, @Param('id') id: string) {
    return this.contactsService.remove(req.tenantId, id);
  }
}