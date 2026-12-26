import type { FastifyInstance } from 'fastify';
import type { MongoContext } from '../db/mongo.js';

export async function registerSummaryRoutes(
  app: FastifyInstance,
  mongo: MongoContext
): Promise<void> {
  app.get('/api/matches/:id/summaries', async (request, reply) => {
    const { id } = request.params as { id: string };
    const match = await mongo.matches.findOne({ _id: id }, { projection: { _id: 1 } });
    if (!match) {
      return reply.status(404).send({
        error: 'NOT_FOUND',
        message: `Match '${id}' not found`,
      });
    }

    const docs = await mongo.summaries
      .find({ matchId: id }, { projection: { _id: 0 } })
      .sort({ round: 1, innings: 1 })
      .toArray();

    return { summaries: docs };
  });
}
