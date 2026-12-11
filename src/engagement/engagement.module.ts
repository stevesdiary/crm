import { Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { EmailModule } from '../email/email.module';
import { OmnichannelModule } from '../omnichannel/omnichannel.module';
import { EngagementController } from './engagement.controller';
import { EngagementService } from './engagement.service';

@Module({
  imports: [EmailModule, OmnichannelModule],
  controllers: [EngagementController],
  providers: [EngagementService],
  exports: [EngagementService],
})
export class EngagementModule implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private readonly logger = new Logger(EngagementModule.name);
  constructor(private readonly svc: EngagementService) {}

  /** Opt-in background runner: set SEQUENCE_RUNNER_ENABLED=true. Claiming is atomic, so multiple instances are safe. */
  onModuleInit() {
    if (process.env.SEQUENCE_RUNNER_ENABLED !== 'true') return;
    this.timer = setInterval(() => this.svc.runDue().catch((e) => this.logger.warn(e.message)), 5 * 60_000);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
}
