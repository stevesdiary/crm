import { Module } from '@nestjs/common';
import { LeadScoringController, SmartListsController } from './sales-intel.controller';
import { LeadScoringService } from './lead-scoring.service';
import { SmartListsService } from './smart-lists.service';

@Module({
  controllers: [SmartListsController, LeadScoringController],
  providers: [SmartListsService, LeadScoringService],
  exports: [SmartListsService, LeadScoringService],
})
export class SalesIntelModule {}
