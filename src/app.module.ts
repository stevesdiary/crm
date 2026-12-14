import { Module, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { EmailModule } from './email/email.module';
import { ChatModule } from './chat/chat.module';
import { AuthModule } from './auth/auth.module';
import { ContactsModule } from './contacts/contacts.module';
import { LeadsModule } from './leads/leads.module';
import { OpportunitiesModule } from './opportunities/opportunities.module';
import { TasksModule } from './tasks/tasks.module';
import { TicketsModule } from './tickets/tickets.module';
import { HealthMetricsModule } from './health-metrics/health-metrics.module';
import { ActivitiesModule } from './activities/activities.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { FilesModule } from './files/files.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AccountsModule } from './accounts/accounts.module';
import { ProductsModule } from './products/products.module';
import { WebsocketModule } from './websocket/websocket.module';
import { HealthModule } from './health/health.module';
import { SecurityMiddleware } from './common/middleware/security.middleware';
import { PipelineModule } from './pipeline/pipeline.module';
import { SalesIntelModule } from './sales-intel/sales-intel.module';
import { OmnichannelModule } from './omnichannel/omnichannel.module';
import { CpqModule } from './cpq/cpq.module';
import { EngagementModule } from './engagement/engagement.module';
import { MarketingModule } from './marketing/marketing.module';
import { SupportModule } from './support/support.module';
import { FieldServiceModule } from './field-service/field-service.module';
import { IntegrationsModule } from './integrations/integrations.module';
import { RolesModule } from './roles/roles.module';
import { AuditModule } from './audit/audit.module';
import { GdprModule } from './gdpr/gdpr.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { WorkflowsModule } from './workflows/workflows.module';
import { SecurityModule } from './security/security.module';
import { EventsModule } from './events/events.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 100,
      },
    ]),
    PrismaModule,
    RedisModule,
    EmailModule,
    ChatModule,
    AuthModule,
    ContactsModule,
    LeadsModule,
    OpportunitiesModule,
    TasksModule,
    TicketsModule,
    HealthMetricsModule,
    ActivitiesModule,
    AnalyticsModule,
    FilesModule,
    NotificationsModule,
    AccountsModule,
    ProductsModule,
    WebsocketModule,
    HealthModule,
    PipelineModule,
    SalesIntelModule,
    OmnichannelModule,
    CpqModule,
    EngagementModule,
    MarketingModule,
    SupportModule,
    FieldServiceModule,
    IntegrationsModule,
    RolesModule,
    AuditModule,
    GdprModule,
    WebhooksModule,
    WorkflowsModule,
    SecurityModule,
    EventsModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(SecurityMiddleware).forRoutes('*');
  }
}
