import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { ZodError } from 'zod';
import { AskService } from './ai/ask.js';
import { CommentaryQueue } from './ai/commentary.js';
import { createLlmRegistry, type LlmRegistry } from './ai/llm.js';
import { ModerationService } from './ai/moderation.js';
import { SummaryService } from './ai/summary.js';
import type { AppConfig } from './config.js';
import type { MongoContext } from './db/mongo.js';
import { MatchRunner } from './engine/runner.js';
import { InMemoryRateLimiter, type RateLimiter } from './middleware/rateLimit.js';
import { InMemoryBus, type Bus } from './realtime/bus.js';
import { WebSocketHub } from './realtime/hub.js';
import { registerAskRoutes } from './routes/ask.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerChatRoutes } from './routes/chat.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerMatchRoutes } from './routes/matches.js';
import { registerPredictionRoutes } from './routes/predictions.js';
import { registerPushRoutes } from './routes/push.js';
import { registerSummaryRoutes } from './routes/summaries.js';
import { PredictionService } from './services/predictions.js';
import { createPushSender, PushService } from './services/push.js';

export interface BuildAppOptions {
  config: AppConfig;
  mongo: MongoContext;
  bus?: Bus;
  redisClient?: Redis;
  runner?: MatchRunner;
  predictionService?: PredictionService;
  rateLimiter?: RateLimiter;
  llm?: LlmRegistry;
  logger?: boolean;
}

export interface BuiltApp {
  app: FastifyInstance;
  bus: Bus;
  runner: MatchRunner;
  hub: WebSocketHub;
  predictionService: PredictionService;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const built = await buildAppWithHub(options);
  return built.app;
}

export async function buildAppWithHub(options: BuildAppOptions): Promise<BuiltApp> {
  const enableLogger = options.logger ?? options.config.NODE_ENV !== 'test';
  const app = Fastify({
    trustProxy: true,
    bodyLimit: 16 * 1024,
    logger: enableLogger
      ? {
          level: 'info',
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'res.headers["set-cookie"]',
              '*.password',
              '*.passwordHash',
              '*.token',
              '*.text',
            ],
            censor: '[REDACTED]',
          },
        }
      : false,
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  });

  await app.register(cors, {
    origin: options.config.CORS_ORIGINS.length > 0 ? options.config.CORS_ORIGINS : false,
    credentials: true,
  });

  const bus = options.bus ?? new InMemoryBus();
  const ownsBus = !options.bus;
  const predictionService = options.predictionService ?? new PredictionService(options.mongo);
  const rateLimiter = options.rateLimiter ?? new InMemoryRateLimiter();
  const llm = options.llm ?? createLlmRegistry(options.config);
  const moderation = new ModerationService(llm.moderation, options.config.LLM_TIMEOUT_MS);
  const askService = new AskService(llm.ask, Math.max(options.config.LLM_TIMEOUT_MS, 6000));
  const summaryService = new SummaryService(
    options.mongo,
    bus,
    llm.commentary,
    options.config.LLM_TIMEOUT_MS
  );
  const commentaryQueue = new CommentaryQueue(
    options.mongo,
    bus,
    llm.commentary,
    options.config.LLM_TIMEOUT_MS
  );
  const pushService = new PushService(options.mongo, createPushSender(options.config));

  const runner =
    options.runner ??
    new MatchRunner(options.mongo, {
      intervalMs: options.config.SIM_INTERVAL_MS,
      instanceId: options.config.INSTANCE_ID,
      bus,
      predictionService,
      commentaryQueue,
      summaryService,
      pushService,
    });

  await runner.ensureDemoMatch();
  await predictionService.catchUpScoring('demo');

  const hub = new WebSocketHub({
    server: app.server,
    mongo: options.mongo,
    bus,
    jwtSecret: options.config.JWT_SECRET,
    wsMaxPerIp: options.config.WS_MAX_PER_IP,
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        message: 'Invalid request payload',
        details: error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    const statusCode =
      typeof error === 'object' &&
      error !== null &&
      'statusCode' in error &&
      typeof error.statusCode === 'number'
        ? error.statusCode
        : 500;

    if (statusCode >= 500) {
      app.log.error(error);
      return reply.status(500).send({
        error: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
      });
    }

    const message =
      error instanceof Error ? error.message : 'Request failed';

    return reply.status(statusCode).send({
      error: 'REQUEST_ERROR',
      message,
    });
  });

  app.get('/api/stats', async () => {
    return {
      instanceId: options.config.INSTANCE_ID,
      isLeader: runner.getIsLeader(),
      wsClients: hub.getClientCount(),
    };
  });

  await registerHealthRoutes(app, options.mongo, options.redisClient);
  await registerAuthRoutes(app, options.mongo, options.config, rateLimiter);
  await registerMatchRoutes(app, options.mongo, options.config, runner);
  await registerPredictionRoutes(app, options.config, predictionService);
  await registerChatRoutes(app, options.mongo, options.config, bus, rateLimiter, moderation);
  await registerAskRoutes(app, options.mongo, options.config, rateLimiter, askService);
  await registerSummaryRoutes(app, options.mongo);
  await registerPushRoutes(app, options.mongo, options.config);

  // Serve built web client in production (or when dist exists outside tests)
  if (options.config.NODE_ENV !== 'test') {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const candidatePaths = [
      path.resolve(currentDir, '../../web/dist'),
      path.resolve(currentDir, '../../../web/dist'),
      path.resolve(process.cwd(), 'apps/web/dist'),
    ];
    const webDistDir = candidatePaths.find((p) => existsSync(path.join(p, 'index.html')));
    if (webDistDir) {
      await app.register(fastifyStatic, {
        root: webDistDir,
        prefix: '/',
        wildcard: false,
      });

      app.setNotFoundHandler((request, reply) => {
        if (
          request.method === 'GET' &&
          !request.url.startsWith('/api') &&
          !request.url.startsWith('/ws')
        ) {
          return reply.sendFile('index.html');
        }
        return reply.status(404).send({
          error: 'NOT_FOUND',
          message: `Route ${request.method}:${request.url} not found`,
        });
      });
    }
  }

  app.addHook('preClose', async () => {
    await commentaryQueue.stop();
    await hub.close();
    predictionService.stopTimers();
    app.server.closeAllConnections?.();
  });

  app.addHook('onClose', async () => {
    if (ownsBus) {
      await bus.close();
    }
  });

  return { app, bus, runner, hub, predictionService };
}
