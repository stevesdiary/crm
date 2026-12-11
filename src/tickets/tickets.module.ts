import { Module } from '@nestjs/common';
import { IntegrationsModule } from '../integrations/integrations.module';
import { TicketsService } from './tickets.service';
import { TicketsController } from './tickets.controller';
import { TicketsRepository } from './tickets.repository';
import { SlaService } from './sla.service';

@Module({
  imports: [IntegrationsModule],
  controllers: [TicketsController],
  providers: [TicketsService, TicketsRepository, SlaService],
  exports: [TicketsService, TicketsRepository, SlaService],
})
export class TicketsModule {}
