import type { FastifyReply, FastifyRequest } from 'fastify';
import jwt from 'jsonwebtoken';
import type { Role } from '@krikbuzz/shared';

export interface AuthUser {
  userId: string;
  email: string;
  name: string;
  role: Role;
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser;
  }
}

export function signAuthToken(
  payload: AuthUser,
  secret: string,
  expiresIn: string
): string {
  return jwt.sign(payload, secret, {
    expiresIn: expiresIn as jwt.SignOptions['expiresIn'],
  });
}

export function verifyAuthToken(token: string, secret: string): AuthUser {
  const decoded = jwt.verify(token, secret) as jwt.JwtPayload;
  if (
    typeof decoded.userId !== 'string' ||
    typeof decoded.email !== 'string' ||
    typeof decoded.name !== 'string' ||
    (decoded.role !== 'fan' && decoded.role !== 'admin')
  ) {
    throw new Error('Invalid token payload');
  }
  return {
    userId: decoded.userId,
    email: decoded.email,
    name: decoded.name,
    role: decoded.role,
  };
}

export function createRequireAuth(jwtSecret: string) {
  return async function requireAuth(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return reply.status(401).send({
        error: 'UNAUTHORIZED',
        message: 'Missing or invalid Authorization header',
      });
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return reply.status(401).send({
        error: 'UNAUTHORIZED',
        message: 'Missing bearer token',
      });
    }

    try {
      request.authUser = verifyAuthToken(token, jwtSecret);
    } catch {
      return reply.status(401).send({
        error: 'UNAUTHORIZED',
        message: 'Invalid or expired token',
      });
    }
  };
}

export function requireRole(...allowedRoles: Role[]) {
  return async function checkRole(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    if (!request.authUser) {
      return reply.status(401).send({
        error: 'UNAUTHORIZED',
        message: 'Authentication required',
      });
    }

    if (!allowedRoles.includes(request.authUser.role)) {
      return reply.status(403).send({
        error: 'FORBIDDEN',
        message: 'Insufficient permissions',
      });
    }
  };
}
