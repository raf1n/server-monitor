import { NestFactory, Reflector } from '@nestjs/core';
import { ValidationPipe, Logger, RequestMethod, ClassSerializerInterceptor } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { setupRequestChecks } from './common/request-origin';

const logger = new Logger('Main');

process.on('uncaughtException', (err) => {
  logger.error('Uncaught exception — exiting', err.stack);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  // Match uncaughtException: fail fast so the process manager can restart us
  // instead of limping along with unresolved state.
  logger.error(
    'Unhandled rejection — exiting',
    reason instanceof Error ? reason.stack : String(reason),
  );
  process.exit(1);
});

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  const configService = app.get(ConfigService);

  // Fail hard in production if JWT_SECRET is the dev default
  if (configService.get<string>('NODE_ENV') === 'production') {
    const secret = configService.get<string>('JWT_SECRET') || '';
    if (secret.length < 32 || secret === 'dev-secret-change-in-production') {
      logger.error(
        'JWT_SECRET must be set to a strong random value in production (min 32 chars). Aborting.',
      );
      process.exit(1);
    }
    if (!configService.get<string>('AGENT_API_KEY')) {
      logger.error('AGENT_API_KEY must be set in production. Aborting.');
      process.exit(1);
    }
  }

  const dashboardOrigin = configService.get<string>('CORS_ORIGIN', 'http://localhost:5173');

  app.use(helmet());
  setupRequestChecks(app, dashboardOrigin);
  app.use(cookieParser());
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  app.setGlobalPrefix('api', {
    exclude: [
      { path: 'ingest', method: RequestMethod.POST },
      { path: 'ingest/logs', method: RequestMethod.POST },
      { path: 'health', method: RequestMethod.GET },
      'agent.js',
      'install.sh',
      'agent-info',
    ],
  });

  app.enableCors({
    origin: dashboardOrigin,
    credentials: true,
  });

  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
  app.useGlobalGuards(new JwtAuthGuard(new Reflector()));

  app.enableShutdownHooks();

  const port = Number(configService.get<string>('PORT', '3300')) || 3300;
  await app.listen(port);
  logger.log(`Backend running on http://localhost:${port} (prefix: /api)`);
}
bootstrap();
