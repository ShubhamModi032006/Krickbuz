import type { FastifyInstance } from 'fastify';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { ChatBodySchema } from '@krikbuzz/shared';
import { hashModerationText, type ModerationService } from '../ai/moderation.js';
import type { AppConfig } from '../config.js';
import type { MongoContext } from '../db/mongo.js';
import { createRequireAuth } from '../middleware/auth.js';
import type { RateLimiter } from '../middleware/rateLimit.js';
import { matchChatChannel, type Bus } from '../realtime/bus.js';

const ChatQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.string().datetime().optional(),
});

const CHAT_RATE_LIMIT = 5;
const CHAT_RATE_WINDOW_MS = 10_000;

export async function registerChatRoutes(
  app: FastifyInstance,
  mongo: MongoContext,
  config: AppConfig,
  bus: Bus,
  rateLimiter: RateLimiter,
  moderation: ModerationService
): Promise<void> {
  const requireAuth = createRequireAuth(config.JWT_SECRET);

  app.post(
    '/api/matches/:id/chat',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const authUser = request.authUser!;

      // 1. Match exists (404)
      const match = await mongo.matches.findOne({ _id: id }, { projection: { _id: 1 } });
      if (!match) {
        return reply.status(404).send({
          error: 'NOT_FOUND',
          message: `Match '${id}' not found`,
        });
      }

      // 2. Zod validation (400)
      const body = ChatBodySchema.parse(request.body);

      // 3. Rate limit BEFORE moderation so spam never costs LLM calls
      const rl = await rateLimiter.consume(
        `chat:${id}:${authUser.userId}`,
        CHAT_RATE_LIMIT,
        CHAT_RATE_WINDOW_MS
      );
      if (!rl.allowed) {
        const retryAfterSec = Math.max(1, Math.ceil(rl.retryAfterMs / 1000));
        return reply
          .status(429)
          .header('Retry-After', String(retryAfterSec))
          .send({
            error: 'RATE_LIMITED',
            retryAfterMs: rl.retryAfterMs,
          });
      }

      // 4. Moderation
      const decision = await moderation.classify(body.text);
      if (!decision.allowed) {
        await mongo.moderationLog.insertOne({
          userId: authUser.userId,
          matchId: id,
          category: decision.category,
          textHash: hashModerationText(body.text),
          createdAt: new Date(),
        });

        return reply.status(422).send({
          error: 'MODERATION_BLOCKED',
          category: decision.category,
        });
      }

      // 5. Store in chat collection
      const docId = new ObjectId();
      const ts = new Date();
      await mongo.chat.insertOne({
        _id: docId,
        matchId: id,
        userId: authUser.userId,
        name: authUser.name,
        text: body.text,
        ts,
      });

      const message = {
        id: docId.toHexString(),
        userId: authUser.userId,
        name: authUser.name,
        text: body.text,
        ts: ts.toISOString(),
      };

      // 6. Broadcast on bus
      await bus.publish(
        matchChatChannel(id),
        JSON.stringify({ type: 'chat', ...message })
      );

      return reply.status(201).send({ message });
    }
  );

  app.get('/api/matches/:id/chat', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { limit, before } = ChatQuerySchema.parse(request.query);

    const match = await mongo.matches.findOne({ _id: id }, { projection: { _id: 1 } });
    if (!match) {
      return reply.status(404).send({
        error: 'NOT_FOUND',
        message: `Match '${id}' not found`,
      });
    }

    const filter: { matchId: string; ts?: { $lt: Date } } = { matchId: id };
    if (before) {
      filter.ts = { $lt: new Date(before) };
    }

    // Fetch newest N, then reverse so response is newest-last
    const docs = await mongo.chat
      .find(filter)
      .sort({ ts: -1 })
      .limit(limit)
      .toArray();

    docs.reverse();

    const messages = docs.map((d) => ({
      id: d._id?.toHexString() ?? '',
      userId: d.userId,
      name: d.name,
      text: d.text,
      ts: d.ts.toISOString(),
    }));

    return { messages };
  });
}
