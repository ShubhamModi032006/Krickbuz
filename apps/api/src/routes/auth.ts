import bcrypt from 'bcrypt';
import type { FastifyInstance } from 'fastify';
import { ObjectId } from 'mongodb';
import { LoginBodySchema, SignupBodySchema } from '@krikbuzz/shared';
import type { AppConfig } from '../config.js';
import type { MongoContext } from '../db/mongo.js';
import { createRequireAuth, requireRole, signAuthToken } from '../middleware/auth.js';

const BCRYPT_ROUNDS = 10;

export async function registerAuthRoutes(
  app: FastifyInstance,
  mongo: MongoContext,
  config: AppConfig
): Promise<void> {
  const requireAuth = createRequireAuth(config.JWT_SECRET);

  app.post('/api/auth/signup', async (request, reply) => {
    const body = SignupBodySchema.parse(request.body);
    const email = body.email.toLowerCase();

    const existing = await mongo.users.findOne({ email });
    if (existing) {
      return reply.status(409).send({
        error: 'CONFLICT',
        message: 'An account with this email already exists',
      });
    }

    const passwordHash = await bcrypt.hash(body.password, BCRYPT_ROUNDS);
    const userId = new ObjectId();

    try {
      await mongo.users.insertOne({
        _id: userId,
        email,
        passwordHash,
        name: body.name,
        role: 'fan', // Always enforce fan role on signup; never trust client input
        createdAt: new Date(),
      });
    } catch (err: unknown) {
      if (typeof err === 'object' && err !== null && 'code' in err && err.code === 11000) {
        return reply.status(409).send({
          error: 'CONFLICT',
          message: 'An account with this email already exists',
        });
      }
      throw err;
    }

    const publicUser = {
      id: userId.toHexString(),
      email,
      name: body.name,
      role: 'fan' as const,
    };

    const token = signAuthToken(
      {
        userId: publicUser.id,
        email: publicUser.email,
        name: publicUser.name,
        role: publicUser.role,
      },
      config.JWT_SECRET,
      config.JWT_EXPIRES_IN
    );

    return reply.status(201).send({ token, user: publicUser });
  });

  app.post('/api/auth/login', async (request, reply) => {
    const body = LoginBodySchema.parse(request.body);
    const email = body.email.toLowerCase();

    const user = await mongo.users.findOne({ email });
    if (!user) {
      return reply.status(401).send({
        error: 'UNAUTHORIZED',
        message: 'Invalid email or password',
      });
    }

    const valid = await bcrypt.compare(body.password, user.passwordHash);
    if (!valid) {
      return reply.status(401).send({
        error: 'UNAUTHORIZED',
        message: 'Invalid email or password',
      });
    }

    const publicUser = {
      id: user._id.toHexString(),
      email: user.email,
      name: user.name,
      role: user.role,
    };

    const token = signAuthToken(
      {
        userId: publicUser.id,
        email: publicUser.email,
        name: publicUser.name,
        role: publicUser.role,
      },
      config.JWT_SECRET,
      config.JWT_EXPIRES_IN
    );

    return reply.status(200).send({ token, user: publicUser });
  });

  app.get('/api/auth/me', { preHandler: [requireAuth] }, async (request) => {
    const authUser = request.authUser!;
    return {
      user: {
        id: authUser.userId,
        email: authUser.email,
        name: authUser.name,
        role: authUser.role,
      },
    };
  });

  app.get(
    '/api/admin/ping',
    { preHandler: [requireAuth, requireRole('admin')] },
    async () => {
      return { ok: true };
    }
  );
}
