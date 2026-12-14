import { Controller, Get, Post, Body, Param, Patch, Delete, UseGuards, Request, UseInterceptors, UploadedFile, Query, BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsIn, IsOptional } from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import { AuditService } from '../audit/audit.service';
import { ContactsImportService, MAX_IMPORT_BYTES } from './contacts-import.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { ContactsService } from './contacts.service';
import { CreateContactDto, UpdateContactDto } from '../common/dto/create-contact.dto';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';

class ImportQuery {
  @IsOptional() @IsIn(['true', 'false']) dryRun?: string;
}

@Controller('contacts')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class ContactsController {
  constructor(private contactsService: ContactsService, private importer: ContactsImportService, private audit: AuditService) {}

  @Post() @RequirePermissions('contacts:write')
  create(@Request() req: any, @Body() createDto: CreateContactDto) {
    return this.contactsService.create(req.tenantId, createDto);
  }

  /** CSV import. `dryRun=true` validates and reports without saving. */
  @Post('import') @RequirePermissions('contacts:write')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMPORT_BYTES, files: 1 } }))
  async import(@Request() req: any, @UploadedFile() file: any, @Query() q: ImportQuery) {
    if (!file) throw new BadRequestException('Choose a CSV file');
    if (!/\.csv$/i.test(file.originalname)) throw new BadRequestException('Upload a .csv file');
    const dryRun = q.dryRun !== 'false';
    const result = await this.importer.run(req.tenantId, file.buffer, dryRun);
    if (!dryRun) await this.audit.fromRequest(req, 'contacts.imported', 'contact', undefined, { imported: result.imported, duplicates: result.duplicates, invalid: result.invalid });
    return result;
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