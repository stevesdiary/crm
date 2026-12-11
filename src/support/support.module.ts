import { Module } from '@nestjs/common';
import { TicketsModule } from '../tickets/tickets.module';
import { KbController, PortalController } from './support.controller';
import { KbService } from './kb.service';
import { PortalService } from './portal.service';

@Module({
  imports: [TicketsModule],
  controllers: [KbController, PortalController],
  providers: [KbService, PortalService],
})
export class SupportModule {}
