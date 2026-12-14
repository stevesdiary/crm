import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { FilesService } from './files.service';
import { FilesController } from './files.controller';
import { FilesRepository } from './files.repository';
import { B2ObjectStorage, ObjectStorage } from './object-storage';

@Module({
  imports: [PrismaModule],
  controllers: [FilesController],
  providers: [FilesService, FilesRepository, { provide: ObjectStorage, useClass: B2ObjectStorage }],
  exports: [FilesService, FilesRepository],
})
export class FilesModule {}
