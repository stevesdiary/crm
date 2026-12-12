import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../../src/app.module';
import { configureApp } from '../../../src/app.setup';
import { PrismaService } from '../../../src/prisma/prisma.service';

export interface TestApp {
  app: INestApplication;
  /** Base URL of the app listening on an ephemeral local port. */
  url: string;
  prisma: PrismaService;
  close: () => Promise<void>;
}

/** Boots the real AppModule with the same global setup as main.ts. */
export async function bootApp(): Promise<TestApp> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  // Lets each test file present its own client IP (X-Forwarded-For) so the
  // per-IP rate limiter doesn't couple test files together.
  app.getHttpAdapter().getInstance().set('trust proxy', true);
  // Listen once on an ephemeral port. (Handing supertest an un-listened server makes it
  // open a fresh listener per request, which causes sporadic ECONNRESETs.)
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as { port: number };
  return { app, url: `http://127.0.0.1:${port}`, prisma: app.get(PrismaService), close: () => app.close() };
}
