import { Module } from '@nestjs/common';
import { InteractionsService } from './interactions.service';
import { OmnichannelController } from './omnichannel.controller';

@Module({
  controllers: [OmnichannelController],
  providers: [InteractionsService],
  exports: [InteractionsService],
})
export class OmnichannelModule {}
