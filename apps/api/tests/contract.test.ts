import type { FastifyInstance } from 'fastify';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { setupTestMongo, type TestMongoHandle } from './helpers/mongoTestEnv.js';

describe('API Contract Tests', () => {
  let mongoHandle: TestMongoHandle;
  let app: FastifyInstance;
  let fanToken: string;
  let adminToken: string;

  const adminEmail = 'admin@krikbuzz.live';
  const adminPassword = 'AdminPassword123!';

  beforeAll(async () => {
    mongoHandle = await setupTestMongo(adminEmail, adminPassword);
    const config = loadConfig({
      NODE_ENV: 'test',
      SIM_ENABLED: 'false',
      JWT_SECRET: 'test-jwt-secret-key-at-least-16-chars',
      JWT_EXPIRES_IN: '1h',
      ADMIN_EMAIL: adminEmail,
      ADMIN_PASSWORD: adminPassword,
    });
    app = await buildApp({ config, mongo: mongoHandle.mongo, logger: false });
    await app.ready();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (mongoHandle) {
      await mongoHandle.cleanup();
    }
  });

  describe('GET /api/health', () => {
    it('returns 200 { status: "ok" }', async () => {
      const res = await request(app.server).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok' });
    });
  });

  describe('Auth & RBAC', () => {
    it('POST /api/auth/signup creates a fan user (ignoring any client role) and returns token', async () => {
      const res = await request(app.server)
        .post('/api/auth/signup')
        .send({
          email: 'fan1@example.com',
          password: 'password123',
          name: 'Fan One',
          role: 'admin',
        });

      expect(res.status).toBe(201);
      expect(res.body.token).toBeTypeOf('string');
      expect(res.body.user).toMatchObject({
        email: 'fan1@example.com',
        name: 'Fan One',
        role: 'fan',
      });
    });

    it('POST /api/auth/signup rejects duplicate email with 409', async () => {
      const res = await request(app.server)
        .post('/api/auth/signup')
        .send({
          email: 'fan1@example.com',
          password: 'password123',
          name: 'Fan Duplicate',
        });

      expect(res.status).toBe(409);
    });

    it('POST /api/auth/signup returns 400 on invalid input', async () => {
      const res = await request(app.server)
        .post('/api/auth/signup')
        .send({
          email: 'not-an-email',
          password: '123',
          name: '',
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('VALIDATION_ERROR');
    });

    it('POST /api/auth/login authenticates fan and returns token', async () => {
      const res = await request(app.server)
        .post('/api/auth/login')
        .send({
          email: 'fan1@example.com',
          password: 'password123',
        });

      expect(res.status).toBe(200);
      expect(res.body.token).toBeTypeOf('string');
      expect(res.body.user.role).toBe('fan');
      fanToken = res.body.token as string;
    });

    it('POST /api/auth/login rejects wrong password with 401', async () => {
      const res = await request(app.server)
        .post('/api/auth/login')
        .send({
          email: 'fan1@example.com',
          password: 'wrong-password',
        });

      expect(res.status).toBe(401);
    });

    it('enforces auth (401) and admin role (403 for fans, 200 for seeded admin)', async () => {
      const unauth = await request(app.server).get('/api/admin/ping');
      expect(unauth.status).toBe(401);

      const fanRes = await request(app.server)
        .get('/api/admin/ping')
        .set('Authorization', `Bearer ${fanToken}`);
      expect(fanRes.status).toBe(403);

      const adminLogin = await request(app.server)
        .post('/api/auth/login')
        .send({ email: adminEmail, password: adminPassword });
      expect(adminLogin.status).toBe(200);
      expect(adminLogin.body.user.role).toBe('admin');
      adminToken = adminLogin.body.token as string;

      const adminRes = await request(app.server)
        .get('/api/admin/ping')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminRes.status).toBe(200);
      expect(adminRes.body).toEqual({ ok: true });
    });
  });

  describe('Stage 2 Match Engine Contract', () => {
    it('GET /api/matches returns live match list including "demo"', async () => {
      const res = await request(app.server).get('/api/matches');
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.matches)).toBe(true);
      const demo = res.body.matches.find((m: { id: string }) => m.id === 'demo');
      expect(demo).toBeDefined();
      expect(demo.teams).toEqual(['India', 'Australia']);
      expect(demo.status).toBe('live');
    });

    it('POST /api/matches/:id/simulate enforces 401/403 and generates balls for admin', async () => {
      const noAuth = await request(app.server).post('/api/matches/demo/simulate').send({ balls: 3 });
      expect(noAuth.status).toBe(401);

      const fanRes = await request(app.server)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ balls: 3 });
      expect(fanRes.status).toBe(403);

      const adminRes = await request(app.server)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ balls: 6 });
      expect(adminRes.status).toBe(200);
      expect(adminRes.body.generated).toBe(6);
      expect(adminRes.body.balls).toHaveLength(6);
      expect(adminRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('GET /api/matches/:id/balls?since=<seq> returns ordered balls and validates since', async () => {
      const allRes = await request(app.server).get('/api/matches/demo/balls');
      expect(allRes.status).toBe(200);
      expect(allRes.body.balls).toHaveLength(6);

      const partialRes = await request(app.server).get('/api/matches/demo/balls?since=4');
      expect(partialRes.status).toBe(200);
      expect(partialRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([5, 6]);

      const beyondRes = await request(app.server).get('/api/matches/demo/balls?since=999');
      expect(beyondRes.status).toBe(200);
      expect(beyondRes.body.balls).toEqual([]);

      const invalidSince = await request(app.server).get('/api/matches/demo/balls?since=-1');
      expect(invalidSince.status).toBe(400);

      const unknownMatch = await request(app.server).get('/api/matches/unknown/balls');
      expect(unknownMatch.status).toBe(404);

      const roundCurrent = await request(app.server).get('/api/matches/demo/balls?round=current');
      expect(roundCurrent.status).toBe(200);
      expect(roundCurrent.body.balls).toHaveLength(6);
    });

    it('GET /api/matches/:id/scoreboard returns computed scoreboard', async () => {
      const res = await request(app.server).get('/api/matches/demo/scoreboard');
      expect(res.status).toBe(200);
      expect(res.body.innings).toBe(1);
      expect(res.body.lastBall.seq).toBe(6);
      expect(typeof res.body.overs).toBe('string');
      expect(typeof res.body.runRate).toBe('number');

      const unknown = await request(app.server).get('/api/matches/unknown/scoreboard');
      expect(unknown.status).toBe(404);
    });

    it('concurrent POST /api/matches/:id/simulate calls never produce duplicate or skipped seq', async () => {
      const [r1, r2] = await Promise.all([
        request(app.server)
          .post('/api/matches/demo/simulate')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ balls: 5 }),
        request(app.server)
          .post('/api/matches/demo/simulate')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ balls: 5 }),
      ]);

      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);

      const allRes = await request(app.server).get('/api/matches/demo/balls?since=6');
      expect(allRes.status).toBe(200);
      const seqs = allRes.body.balls.map((b: { seq: number }) => b.seq);
      expect(seqs).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
    });
  });

  describe('Stage 4 Predictions & Leaderboard Contract', () => {
    let fan2Token: string;

    it('POST /api/matches/:id/predictions enforces 401, 400, 404, 201, 409 ALREADY_PREDICTED, and allows multiple users/overs', async () => {
      const noAuth = await request(app.server)
        .post('/api/matches/demo/predictions')
        .send({ innings: 1, over: 0, bucket: '0-5' });
      expect(noAuth.status).toBe(401);

      const badBody = await request(app.server)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ innings: 3, over: 25, bucket: 'invalid' });
      expect(badBody.status).toBe(400);

      const unknownMatch = await request(app.server)
        .post('/api/matches/unknown/predictions')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ innings: 1, over: 0, bucket: '0-5' });
      expect(unknownMatch.status).toBe(404);

      // Clean balls so over 5 is definitely open
      const openRes = await request(app.server).get('/api/matches/demo/predictions/open');
      expect(openRes.status).toBe(200);
      expect(openRes.body.open).toBe(true);

      const targetOver = 10;
      const createRes = await request(app.server)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ innings: 1, over: targetOver, bucket: '6-10' });
      expect(createRes.status).toBe(201);
      expect(createRes.body.prediction).toMatchObject({
        innings: 1,
        over: targetOver,
        bucket: '6-10',
        scored: false,
      });

      // Duplicate prediction -> 409 ALREADY_PREDICTED
      const dupRes = await request(app.server)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ innings: 1, over: targetOver, bucket: '11+' });
      expect(dupRes.status).toBe(409);
      expect(dupRes.body.error).toBe('ALREADY_PREDICTED');

      // Same user can predict a different over
      const otherOverRes = await request(app.server)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ innings: 1, over: targetOver + 1, bucket: '11+' });
      expect(otherOverRes.status).toBe(201);

      // Different user can predict the same over
      const signup2 = await request(app.server)
        .post('/api/auth/signup')
        .send({ email: 'fan2@example.com', password: 'password123', name: 'Fan Two' });
      fan2Token = signup2.body.token as string;

      const fan2Res = await request(app.server)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan2Token}`)
        .send({ innings: 1, over: targetOver, bucket: '0-5' });
      expect(fan2Res.status).toBe(201);

      // GET /predictions/me
      const mePreds = await request(app.server)
        .get('/api/matches/demo/predictions/me')
        .set('Authorization', `Bearer ${fanToken}`);
      expect(mePreds.status).toBe(200);
      expect(mePreds.body.predictions.length).toBeGreaterThanOrEqual(2);
    });

    it('POST /api/matches/:id/predictions rejects with 409 OVER_LOCKED once first delivery (even a wide) is stored', async () => {
      // Over 0 already has balls from Stage 2 simulate tests
      const lockedRes = await request(app.server)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ innings: 1, over: 0, bucket: '0-5' });
      expect(lockedRes.status).toBe(409);
      expect(lockedRes.body.error).toBe('OVER_LOCKED');

      // Explicitly insert a wide as the first delivery of over 15
      await mongoHandle.mongo.balls.insertOne({
        matchId: 'demo',
        round: 1,
        seq: 9999,
        innings: 1,
        over: 15,
        ball: 0,
        legal: false,
        runs: 1,
        extras: { type: 'wide', runs: 1 },
        wicket: null,
        batter: 'R. Sharma',
        bowler: 'M. Starc',
        ts: new Date().toISOString(),
      });

      const wideLockedRes = await request(app.server)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ innings: 1, over: 15, bucket: '6-10' });
      expect(wideLockedRes.status).toBe(409);
      expect(wideLockedRes.body.error).toBe('OVER_LOCKED');
    });

    it('GET /api/matches/:id/leaderboard returns ranked fan scores', async () => {
      const res = await request(app.server).get('/api/matches/demo/leaderboard?limit=10');
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.leaderboard)).toBe(true);
    });
  });

  describe('Stage 5 Chat & Ask Contract', () => {
    it('POST /api/matches/:id/chat enforces rate limit (429) and moderation (422)', async () => {
      const blocked = await request(app.server)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ text: 'you are bhenchod' });
      expect(blocked.status).toBe(422);

      for (let i = 0; i < 4; i++) {
        const ok = await request(app.server)
          .post('/api/matches/demo/chat')
          .set('Authorization', `Bearer ${fanToken}`)
          .send({ text: `Great match ${i}` });
        expect(ok.status).toBe(201);
      }

      const limited = await request(app.server)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ text: 'Over limit' });
      expect(limited.status).toBe(429);
      expect(limited.headers['retry-after']).toBeDefined();
    });

    it('POST /api/matches/:id/ask returns grounded answer', async () => {
      const res = await request(app.server)
        .post('/api/matches/demo/ask')
        .send({ question: 'What is the current score?' });
      expect(res.status).toBe(200);
      expect(res.body.refused).toBe(false);
      expect(typeof res.body.answer).toBe('string');
      expect(res.body.grounding?.tool).toBe('currentScore');
    });
  });
});
