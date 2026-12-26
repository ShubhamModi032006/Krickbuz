import { existsSync } from 'node:fs';
import path from 'node:path';
import { Redis } from 'ioredis';
import { CommentaryQueue } from './ai/commentary.js';
import { createLlmRegistry } from './ai/llm.js';
import { SummaryService } from './ai/summary.js';
import { buildAppWithHub } from './app.js';
import { loadConfig } from './config.js';
import { connectMongo, seedAdminUser } from './db/mongo.js';
import { RedisLeaderLock } from './engine/leader.js';
import { MatchRunner } from './engine/runner.js';
import { InMemoryRateLimiter, RedisRateLimiter, type RateLimiter } from './middleware/rateLimit.js';
import { InMemoryBus, RedisBus, type Bus } from './realtime/bus.js';
import { PredictionService } from './services/predictions.js';
import { createPushSender, PushService } from './services/push.js';

async function main(): Promise<void> {
  const envCandidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
  ];
  for (const envPath of envCandidates) {
    if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(envPath);
      break;
    }
  }

  const config = loadConfig();
  const mongo = await connectMongo(config.MONGO_URI);
  await seedAdminUser(mongo, config.ADMIN_EMAIL, config.ADMIN_PASSWORD);

  let bus: Bus;
  let redisClient: Redis | undefined;
  let leaderLock: RedisLeaderLock | undefined;
  let rateLimiter: RateLimiter;

  if (config.REDIS_URL) {
    bus = new RedisBus(config.REDIS_URL);
    redisClient = new Redis(config.REDIS_URL);
    leaderLock = new RedisLeaderLock(redisClient);
    rateLimiter = new RedisRateLimiter(redisClient);
    console.log(`[Server] Connected to Redis bus, leader lock & rate limiter (${config.INSTANCE_ID})`);
  } else {
    bus = new InMemoryBus();
    rateLimiter = new InMemoryRateLimiter();
    console.log(`[Server] REDIS_URL not set; using InMemoryBus (${config.INSTANCE_ID})`);
  }

  const llm = createLlmRegistry(config);
  const predictionService = new PredictionService(mongo);
  const summaryService = new SummaryService(mongo, bus, llm.commentary, config.LLM_TIMEOUT_MS);
  const commentaryQueue = new CommentaryQueue(mongo, bus, llm.commentary, config.LLM_TIMEOUT_MS);
  const pushService = new PushService(mongo, createPushSender(config));
  const runner = new MatchRunner(mongo, {
    intervalMs: config.SIM_INTERVAL_MS,
    instanceId: config.INSTANCE_ID,
    bus,
    leaderLock,
    predictionService,
    commentaryQueue,
    summaryService,
    pushService,
  });

  const { app } = await buildAppWithHub({
    config,
    mongo,
    bus,
    redisClient,
    runner,
    predictionService,
    rateLimiter,
    llm,
  });

  if (config.SIM_ENABLED) {
    await runner.start();
    app.log.info(`MatchRunner started (interval: ${config.SIM_INTERVAL_MS}ms)`);
  }

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    app.log.info('Shutting down gracefully...');
    await runner.stop();
    await app.close();
    await bus.close();
    if (redisClient) {
      await redisClient.quit();
    }
    await mongo.client.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: config.PORT, host: '0.0.0.0' });
  app.log.info(`API listening on port ${config.PORT} (instance: ${config.INSTANCE_ID})`);
}

main().catch((err) => {
  console.error('Failed to start API server:', err);
  process.exit(1);
});
