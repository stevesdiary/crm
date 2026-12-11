import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { OpportunitiesService } from './opportunities.service';
import { PipelineModule } from '../pipeline/pipeline.module';
import { OpportunitiesController } from './opportunities.controller';
import { OpportunitiesRepository } from './opportunities.repository';

@Module({
  imports: [PrismaModule, PipelineModule],
  controllers: [OpportunitiesController],
  providers: [OpportunitiesService, OpportunitiesRepository],
  exports: [OpportunitiesService, OpportunitiesRepository],
})
export class OpportunitiesModule {}