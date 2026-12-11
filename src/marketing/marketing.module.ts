import { Module } from '@nestjs/common';
import { EmailModule } from '../email/email.module';
import { SalesIntelModule } from '../sales-intel/sales-intel.module';
import { DeliveryService } from './delivery.service';
import { MarketingController, PublicMarketingController } from './marketing.controller';
import { MarketingService } from './marketing.service';

@Module({
  imports: [EmailModule, SalesIntelModule],
  controllers: [MarketingController, PublicMarketingController],
  providers: [MarketingService, DeliveryService],
})
export class MarketingModule {}
