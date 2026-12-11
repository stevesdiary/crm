import { Module } from '@nestjs/common';
import { IntegrationsModule } from '../integrations/integrations.module';
import { PipelineModule } from '../pipeline/pipeline.module';
import { OrdersController, QuotesController } from './cpq.controller';
import { CpqService } from './cpq.service';

@Module({
  imports: [PipelineModule, IntegrationsModule],
  controllers: [QuotesController, OrdersController],
  providers: [CpqService],
  exports: [CpqService],
})
export class CpqModule {}
