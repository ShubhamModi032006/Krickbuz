import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { MongoContext } from '../db/mongo.js';
import { verifyAuthToken } from '../middleware/auth.js';

const SubscribeBodySchema = z.object({
  matchId: z.string().trim().min(1).max(64),
  subscription: z.object({
    endpoint: z.string().url().max(2048),
    keys: z.object({
      p256dh: z.string().min(1).max(512),
      auth: z.string().min(1).max(512),
    }),
  }),
});

const UnsubscribeBodySchema = z.object({
  endpoint: z.string().url().max(2048),
});

export async function registerPushRoutes(
  app: FastifyInstance,
  mongo: MongoContext,
  config: AppConfig
): Promise<void> {
  app.get('/api/push/key', async () => {
    const publicKey = config.VAPID_PUBLIC_KEY ?? null;
    return {
      publicKey,
      enabled: Boolean(config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY),
    };
  });

  app.post('/api/push/subscribe', async (request, reply) => {
    const body = SubscribeBodySchema.parse(request.body);
    let userId: string | undefined;
    const authHeader = request.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      try {
        userId = verifyAuthToken(authHeader.slice(7), config.JWT_SECRET).userId;
      } catch {
        // Auth is optional for push subscriptions
      }
    }

    const now = new Date();
    await mongo.pushSubscriptions.updateOne(
      { endpoint: body.subscription.endpoint },
      {
        $set: {
          matchId: body.matchId,
          keys: body.subscription.keys,
          userId,
          updatedAt: now,
        },
        $setOnInsert: {
          endpoint: body.subscription.endpoint,
          createdAt: now,
        },
      },
      { upsert: true }
    );

    return reply.status(201).send({ subscribed: true });
  });

  app.delete('/api/push/subscribe', async (request, reply) => {
    const body = UnsubscribeBodySchema.parse(request.body);
    await mongo.pushSubscriptions.deleteOne({ endpoint: body.endpoint });
    return reply.status(200).send({ unsubscribed: true });
  });
}
