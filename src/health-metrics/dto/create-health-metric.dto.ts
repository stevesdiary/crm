import { IsInt, IsEnum, IsObject, IsOptional, IsUUID, Min, Max } from 'class-validator';

enum HealthMetricStatus {
  healthy = 'healthy',
  at_risk = 'at_risk',
  critical = 'critical'
}

export class CreateHealthMetricDto {
  @IsInt()
  @Min(0)
  @Max(100)
  score!: number;

  @IsObject()
  factors!: {
    loginFrequency: number;
    featureUsage: number;
    supportTickets: number;
    lastActivity: Date;
    engagement: number;
  };

  @IsEnum(HealthMetricStatus)
  status!: HealthMetricStatus;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  churnProbability?: number;

  @IsUUID()
  contactId!: string;
}