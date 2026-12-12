import { INestApplication, ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import compression from 'compression';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

/**
 * Cross-cutting configuration shared by the real server (main.ts) and the
 * end-to-end tests, so the tests exercise exactly what production runs.
 */
export function configureApp(app: INestApplication): void {
  // Security middleware
  app.use(helmet());
  app.use(compression());

  // Client uses /api/v1/*; auth and health stay unprefixed for existing callers
  app.setGlobalPrefix('api/v1', { exclude: ['auth/(.*)', 'health'] });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      disableErrorMessages: process.env.NODE_ENV === 'production',
    }),
  );

  app.useGlobalFilters(new HttpExceptionFilter());
}
