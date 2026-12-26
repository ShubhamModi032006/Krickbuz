import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import type { MongoContext } from '../db/mongo.js';

export async function registerHealthRoutes(
  app: FastifyInstance,
  mongo?: MongoContext,
  redisClient?: Redis
): Promise<void> {
  app.get('/api/health', async () => {
    return { status: 'ok' };
  });

  app.get('/api/ready', async (_request, reply) => {
    let mongoOk = !mongo;
    if (mongo) {
      try {
        await mongo.db.command({ ping: 1 });
        mongoOk = true;
      } catch {
        mongoOk = false;
      }
    }

    let redisStatus: 'ok' | 'error' | 'not_configured' = 'not_configured';
    if (redisClient) {
      try {
        const pong = await redisClient.ping();
        redisStatus = pong === 'PONG' ? 'ok' : 'error';
      } catch {
        redisStatus = 'error';
      }
    }

    const ready = mongoOk && redisStatus !== 'error';
    return reply.status(ready ? 200 : 503).send({
      status: ready ? 'ready' : 'not_ready',
      mongo: mongoOk ? 'ok' : 'error',
      redis: redisStatus,
    });
  });
}
