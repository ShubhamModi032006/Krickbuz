import type { FastifyInstance } from 'fastify';
import { AskBodySchema, type Ball } from '@krikbuzz/shared';
import type { AskService } from '../ai/ask.js';
import type { AppConfig } from '../config.js';
import type { MongoContext } from '../db/mongo.js';
import { verifyAuthToken } from '../middleware/auth.js';
import type { RateLimiter } from '../middleware/rateLimit.js';

const ASK_RATE_LIMIT = 10;
const ASK_RATE_WINDOW_MS = 60_000;

export async function registerAskRoutes(
  app: FastifyInstance,
  mongo: MongoContext,
  config: AppConfig,
  rateLimiter: RateLimiter,
  askService: AskService
): Promise<void> {
  app.post('/api/matches/:id/ask', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = AskBodySchema.parse(request.body);

    const match = await mongo.matches.findOne({ _id: id });
    if (!match) {
      return reply.status(404).send({
        error: 'NOT_FOUND',
        message: `Match '${id}' not found`,
      });
    }

    let rateKey = `ask:ip:${request.ip}`;
    const authHeader = request.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      if (token) {
        try {
          const user = verifyAuthToken(token, config.JWT_SECRET);
          rateKey = `ask:user:${user.userId}`;
        } catch {
          // Optional auth; fall back to IP key
        }
      }
    }

    const rl = await rateLimiter.consume(rateKey, ASK_RATE_LIMIT, ASK_RATE_WINDOW_MS);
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

    const balls = (await mongo.balls
      .find({ matchId: id }, { projection: { _id: 0 } })
      .sort({ seq: 1 })
      .toArray()) as Ball[];

    const result = await askService.ask(body.question, match, balls);
    return reply.status(200).send(result);
  });
}
