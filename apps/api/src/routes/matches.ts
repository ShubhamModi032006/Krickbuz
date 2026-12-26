import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { scoreboard, SimulateBodySchema, type Ball } from '@krikbuzz/shared';
import type { AppConfig } from '../config.js';
import type { MongoContext } from '../db/mongo.js';
import type { MatchRunner } from '../engine/runner.js';
import { createRequireAuth, requireRole } from '../middleware/auth.js';

const BallsQuerySchema = z.object({
  since: z
    .string()
    .regex(/^\d+$/, 'since must be a non-negative integer')
    .transform((v) => Number.parseInt(v, 10))
    .optional(),
  round: z.enum(['current']).optional(),
});

export async function registerMatchRoutes(
  app: FastifyInstance,
  mongo: MongoContext,
  config: AppConfig,
  runner: MatchRunner
): Promise<void> {
  const requireAuth = createRequireAuth(config.JWT_SECRET);

  app.get('/api/matches', async () => {
    await runner.ensureDemoMatch();
    const matches = await mongo.matches.find({}).sort({ createdAt: 1 }).toArray();

    const summaries = await Promise.all(
      matches.map(async (m) => {
        const balls = (await mongo.balls
          .find({ matchId: m._id }, { projection: { _id: 0 } })
          .sort({ seq: 1 })
          .toArray()) as Ball[];
        const sb = scoreboard(balls, m.currentInnings);
        return {
          id: m._id,
          teams: m.teams,
          status: m.status,
          innings: m.currentInnings,
          score: {
            runs: sb.runs,
            wickets: sb.wickets,
            overs: sb.overs,
            runRate: sb.runRate,
          },
        };
      })
    );

    return { matches: summaries };
  });

  app.get('/api/matches/:id/balls', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { since = 0, round } = BallsQuerySchema.parse(request.query);

    const match = await mongo.matches.findOne({ _id: id });
    if (!match) {
      return reply.status(404).send({
        error: 'NOT_FOUND',
        message: `Match '${id}' not found`,
      });
    }

    const filter: { matchId: string; seq?: { $gt: number }; round?: number } = {
      matchId: id,
    };

    if (round === 'current') {
      filter.round = match.currentRound ?? 1;
      if (since > 0) {
        filter.seq = { $gt: since };
      }
    } else {
      filter.seq = { $gt: since };
    }

    const balls = (await mongo.balls
      .find(filter, { projection: { _id: 0 } })
      .sort({ seq: 1 })
      .toArray()) as Ball[];

    return { balls };
  });

  app.get('/api/matches/:id/scoreboard', async (request, reply) => {
    const { id } = request.params as { id: string };
    const match = await mongo.matches.findOne({ _id: id });
    if (!match) {
      return reply.status(404).send({
        error: 'NOT_FOUND',
        message: `Match '${id}' not found`,
      });
    }

    const balls = (await mongo.balls
      .find({ matchId: id }, { projection: { _id: 0 } })
      .sort({ seq: 1 })
      .toArray()) as Ball[];

    return scoreboard(balls, match.currentInnings);
  });

  app.post(
    '/api/matches/:id/simulate',
    { preHandler: [requireAuth, requireRole('admin')] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const body = SimulateBodySchema.parse(request.body ?? {});

      const match = await mongo.matches.findOne({ _id: id });
      if (!match) {
        return reply.status(404).send({
          error: 'NOT_FOUND',
          message: `Match '${id}' not found`,
        });
      }

      const generated = await runner.emitBalls(id, body.balls);
      return reply.status(200).send({
        generated: generated.length,
        balls: generated,
      });
    }
  );
}
