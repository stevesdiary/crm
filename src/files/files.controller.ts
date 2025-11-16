import { Controller, Post, Delete, Get, Param, Query, UseInterceptors, UploadedFile, UseGuards } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { FilesService } from './files.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';

@Controller('files')
@UseGuards(JwtAuthGuard, TenantGuard)
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  async uploadFile(
    @UploadedFile() file: Express.Multer.File,
    @Query('tenantId') tenantId: string,
    @Query('requestId') requestId: string,
    @Query('entityType') entityType: string,
  ) {
    return this.filesService.uploadFile(file, tenantId, requestId, entityType);
  }

  @Delete(':key')
  async deleteFile(@Param('key') key: string) {
    await this.filesService.deleteFile(key);
    return { message: 'File deleted successfully' };
  }

  @Get('signed-url/:key')
  async getSignedUrl(@Param('key') key: string) {
    const url = await this.filesService.getSignedUrl(key);
    return { url };
  }
}