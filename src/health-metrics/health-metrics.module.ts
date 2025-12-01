import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { HealthMetricsService } from './health-metrics.service';
import { HealthMetricsController } from './health-metrics.controller';
import { HealthMetricsRepository } from './health-metrics.repository';

@Module({
  imports: [PrismaModule],
  controllers: [HealthMetricsController],
  providers: [HealthMetricsService, HealthMetricsRepository],
  exports: [HealthMetricsService, HealthMetricsRepository],
})
export class HealthMetricsModule {}