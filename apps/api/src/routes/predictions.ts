import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CreatePredictionBodySchema } from '@krikbuzz/shared';
import type { AppConfig } from '../config.js';
import { createRequireAuth, verifyAuthToken } from '../middleware/auth.js';
import { PredictionError, type PredictionService } from '../services/predictions.js';

const LeaderboardQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export async function registerPredictionRoutes(
  app: FastifyInstance,
  config: AppConfig,
  predictionService: PredictionService
): Promise<void> {
  const requireAuth = createRequireAuth(config.JWT_SECRET);

  app.post(
    '/api/matches/:id/predictions',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = CreatePredictionBodySchema.parse(request.body);
      const userId = request.authUser!.userId;

      try {
        const prediction = await predictionService.createPrediction(id, userId, body);
        return reply.status(201).send({ prediction });
      } catch (err) {
        if (err instanceof PredictionError) {
          return reply.status(err.statusCode).send({
            error: err.errorCode,
            message: err.message,
          });
        }
        throw err;
      }
    }
  );

  app.get(
    '/api/matches/:id/predictions/me',
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const userId = request.authUser!.userId;

      try {
        const result = await predictionService.getMyPredictions(id, userId);
        return reply.status(200).send(result);
      } catch (err) {
        if (err instanceof PredictionError) {
          return reply.status(err.statusCode).send({
            error: err.errorCode,
            message: err.message,
          });
        }
        throw err;
      }
    }
  );

  app.get('/api/matches/:id/predictions/open', async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      const result = await predictionService.getOpenOver(id);
      return reply.status(200).send(result);
    } catch (err) {
      if (err instanceof PredictionError) {
        return reply.status(err.statusCode).send({
          error: err.errorCode,
          message: err.message,
        });
      }
      throw err;
    }
  });

  app.get('/api/matches/:id/leaderboard', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { limit } = LeaderboardQuerySchema.parse(request.query);

    let meUserId: string | undefined;
    const authHeader = request.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      if (token) {
        try {
          meUserId = verifyAuthToken(token, config.JWT_SECRET).userId;
        } catch {
          // Optional auth; ignore invalid token
        }
      }
    }

    try {
      const result = await predictionService.getLeaderboard(id, limit, meUserId);
      return reply.status(200).send(result);
    } catch (err) {
      if (err instanceof PredictionError) {
        return reply.status(err.statusCode).send({
          error: err.errorCode,
          message: err.message,
        });
      }
      throw err;
    }
  });
}
