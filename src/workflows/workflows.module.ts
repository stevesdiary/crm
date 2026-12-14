import { Module } from '@nestjs/common';
import { TicketsModule } from '../tickets/tickets.module';
import { WorkflowsController } from './workflows.controller';
import { WorkflowsService } from './workflows.service';

@Module({ imports: [TicketsModule], controllers: [WorkflowsController], providers: [WorkflowsService] })
export class WorkflowsModule {}
