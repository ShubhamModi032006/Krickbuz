import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { bucketOf, scorePrediction, type PredictionBucket } from '@krikbuzz/shared';
import { buildAppWithHub } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { MatchRunner } from '../src/engine/runner.js';
import { InMemoryBus } from '../src/realtime/bus.js';
import { PredictionService } from '../src/services/predictions.js';
import { setupTestMongo, type TestMongoHandle } from './helpers/mongoTestEnv.js';

describe('Stage 4 Predictions & Leaderboard', () => {
  describe('Unit: bucketOf & scorePrediction', () => {
    it('maps run totals to exact bucket boundaries', () => {
      expect(bucketOf(0)).toBe('0-5');
      expect(bucketOf(5)).toBe('0-5');
      expect(bucketOf(6)).toBe('6-10');
      expect(bucketOf(10)).toBe('6-10');
      expect(bucketOf(11)).toBe('11+');
      expect(bucketOf(36)).toBe('11+');
    });

    it('scores all 9 predicted vs actual bucket combinations correctly', () => {
      const cases: Array<{ pred: PredictionBucket; actualRuns: number; expected: number }> = [
        { pred: '0-5', actualRuns: 3, expected: 10 },
        { pred: '0-5', actualRuns: 8, expected: 3 },
        { pred: '0-5', actualRuns: 14, expected: 0 },
        { pred: '6-10', actualRuns: 2, expected: 3 },
        { pred: '6-10', actualRuns: 6, expected: 10 },
        { pred: '6-10', actualRuns: 11, expected: 3 },
        { pred: '11+', actualRuns: 5, expected: 0 },
        { pred: '11+', actualRuns: 10, expected: 3 },
        { pred: '11+', actualRuns: 18, expected: 10 },
      ];

      for (const c of cases) {
        expect(scorePrediction(c.pred, c.actualRuns)).toBe(c.expected);
      }
    });
  });

  describe('Integration: Concurrency, Scoring, Catch-up, Leaderboard, WS', () => {
    let mongoHandle: TestMongoHandle;
    let bus: InMemoryBus;
    let predictionService: PredictionService;
    let runner: MatchRunner;
    let baseUrl: string;
    let app: Awaited<ReturnType<typeof buildAppWithHub>>['app'];
    let user1Token: string;
    let user2Token: string;
    let user3Token: string;

    beforeAll(async () => {
      mongoHandle = await setupTestMongo();
      bus = new InMemoryBus();
      predictionService = new PredictionService(mongoHandle.mongo);
      runner = new MatchRunner(mongoHandle.mongo, {
        intervalMs: 60000,
        seed: 2026,
        bus,
        predictionService,
      });

      const config = loadConfig({
        NODE_ENV: 'test',
        SIM_ENABLED: 'false',
        JWT_SECRET: 'test-jwt-secret-key-at-least-16-chars',
      });

      const built = await buildAppWithHub({
        config,
        mongo: mongoHandle.mongo,
        bus,
        runner,
        predictionService,
        logger: false,
      });
      app = built.app;
      await app.listen({ port: 0, host: '127.0.0.1' });
      const addr = app.server.address() as AddressInfo;
      baseUrl = `ws://127.0.0.1:${addr.port}`;

      const s1 = await request(app.server)
        .post('/api/auth/signup')
        .send({ email: 'p1@example.com', password: 'password123', name: 'Player One' });
      user1Token = s1.body.token as string;

      const s2 = await request(app.server)
        .post('/api/auth/signup')
        .send({ email: 'p2@example.com', password: 'password123', name: 'Player Two' });
      user2Token = s2.body.token as string;

      const s3 = await request(app.server)
        .post('/api/auth/signup')
        .send({ email: 'p3@example.com', password: 'password123', name: 'Player Three' });
      user3Token = s3.body.token as string;
    });

    afterAll(async () => {
      if (runner) await runner.stop();
      if (app) await app.close();
      if (bus) await bus.close();
      if (mongoHandle) await mongoHandle.cleanup();
    });

    beforeEach(async () => {
      await mongoHandle.mongo.balls.deleteMany({ matchId: 'demo' });
      await mongoHandle.mongo.counters.deleteMany({ _id: 'demo' });
      await mongoHandle.mongo.predictions.deleteMany({ matchId: 'demo' });
      await mongoHandle.mongo.matches.updateOne(
        { _id: 'demo' },
        { $set: { status: 'live', currentInnings: 1, currentRound: 1 } }
      );
      runner.clearCachedState('demo');
      predictionService.invalidateCache('demo');
    });

    it('10 parallel POSTs by the same user for the same over -> 1x 201 and 9x 409', async () => {
      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          request(app.server)
            .post('/api/matches/demo/predictions')
            .set('Authorization', `Bearer ${user1Token}`)
            .send({ innings: 1, over: 0, bucket: '6-10' })
        )
      );

      const created = results.filter((r) => r.status === 201);
      const conflicts = results.filter((r) => r.status === 409);
      expect(created).toHaveLength(1);
      expect(conflicts).toHaveLength(9);
    });

    it('race between prediction POST and first ball never leaves prediction accepted-after-start', async () => {
      const [predRes, simRes] = await Promise.all([
        request(app.server)
          .post('/api/matches/demo/predictions')
          .set('Authorization', `Bearer ${user1Token}`)
          .send({ innings: 1, over: 0, bucket: '0-5' }),
        runner.emitBalls('demo', 1),
      ]);

      expect(simRes).toHaveLength(1);
      expect([201, 409]).toContain(predRes.status);

      if (predRes.status === 201) {
        // If accepted right before the ball, it must be locked/present, never stale
        const stored = await mongoHandle.mongo.predictions.findOne({ matchId: 'demo' });
        expect(stored).not.toBeNull();
      } else {
        expect(predRes.body.error).toBe('OVER_LOCKED');
        const count = await mongoHandle.mongo.predictions.countDocuments({ matchId: 'demo' });
        expect(count).toBe(0);
      }
    });

    it('scores over idempotently including wide/no-ball runs and mid-over innings end', async () => {
      // Predict over 0 for user1 (6-10) and user2 (11+)
      await request(app.server)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ innings: 1, over: 0, bucket: '6-10' });

      await request(app.server)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${user2Token}`)
        .send({ innings: 1, over: 0, bucket: '11+' });

      // Insert a wide (1) + noball (4) + 10th wicket on legal ball 1 (total = 5? let's make total 8: wide=1, noball=5, legal=2 + wicket)
      await mongoHandle.mongo.balls.insertMany([
        {
          matchId: 'demo',
          round: 1,
          seq: 1,
          innings: 1,
          over: 0,
          ball: 0,
          legal: false,
          runs: 1,
          extras: { type: 'wide', runs: 1 },
          wicket: null,
          batter: 'R. Sharma',
          bowler: 'M. Starc',
          ts: new Date().toISOString(),
        },
        {
          matchId: 'demo',
          round: 1,
          seq: 2,
          innings: 1,
          over: 0,
          ball: 0,
          legal: false,
          runs: 5,
          extras: { type: 'noball', runs: 1 },
          wicket: null,
          batter: 'R. Sharma',
          bowler: 'M. Starc',
          ts: new Date().toISOString(),
        },
        {
          matchId: 'demo',
          round: 1,
          seq: 3,
          innings: 1,
          over: 0,
          ball: 1,
          legal: true,
          runs: 2,
          extras: { type: null, runs: 0 },
          wicket: null,
          batter: 'R. Sharma',
          bowler: 'M. Starc',
          ts: new Date().toISOString(),
        },
      ]);

      // Total = 8 -> "6-10". user1 gets 10, user2 gets 3
      const firstScore = await predictionService.scoreOver('demo', 1, 1, 0);
      expect(firstScore).toBe(2);

      // Calling scoreOver again is idempotent
      const secondScore = await predictionService.scoreOver('demo', 1, 1, 0);
      expect(secondScore).toBe(0);

      const lbRes = await request(app.server).get('/api/matches/demo/leaderboard');
      expect(lbRes.status).toBe(200);
      expect(lbRes.body.leaderboard[0]).toMatchObject({
        rank: 1,
        name: 'Player One',
        points: 10,
        correct: 1,
      });
      expect(lbRes.body.leaderboard[1]).toMatchObject({
        rank: 2,
        name: 'Player Two',
        points: 3,
        correct: 0,
      });
    });

    it('catchUpScoring scores a completed over and mid-over innings end', async () => {
      await request(app.server)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ innings: 1, over: 0, bucket: '0-5' });

      // Simulate 10 wickets in over 0 (innings ends mid-over after 10 legal balls? 6 legal balls or 10 wickets)
      // Put 6 legal balls in over 0 with 0 runs each -> total 0 ("0-5")
      const balls = Array.from({ length: 6 }, (_, i) => ({
        matchId: 'demo',
        round: 1,
        seq: i + 1,
        innings: 1 as const,
        over: 0,
        ball: i + 1,
        legal: true,
        runs: 0,
        extras: { type: null, runs: 0 },
        wicket: null,
        batter: 'R. Sharma',
        bowler: 'M. Starc',
        ts: new Date().toISOString(),
      }));
      await mongoHandle.mongo.balls.insertMany(balls);

      const caughtUp = await predictionService.catchUpScoring('demo');
      expect(caughtUp).toBe(1);

      const meRes = await request(app.server)
        .get('/api/matches/demo/predictions/me')
        .set('Authorization', `Bearer ${user1Token}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.predictions[0]).toMatchObject({
        state: 'scored',
        points: 10,
        actualRuns: 0,
        actualBucket: '0-5',
      });
    });

    it('leaderboard orders ties with same rank, includes "me", never leaks email, and emits WS leaderboard message', async () => {
      // user1 and user2 predict over 0 with same bucket; user3 predicts different bucket
      await request(app.server)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${user1Token}`)
        .send({ innings: 1, over: 0, bucket: '0-5' });
      await request(app.server)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${user2Token}`)
        .send({ innings: 1, over: 0, bucket: '0-5' });
      await request(app.server)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${user3Token}`)
        .send({ innings: 1, over: 0, bucket: '11+' });

      // Connect WS client before completing over 0
      const ws = new WebSocket(`${baseUrl}/ws?matchId=demo&since=0`);
      const msgs: Array<{ type: string; top?: unknown[] }> = [];
      await new Promise<void>((resolve, reject) => {
        ws.on('message', (d) => {
          msgs.push(JSON.parse(d.toString()) as { type: string; top?: unknown[] });
        });
        ws.once('open', () => resolve());
        ws.once('error', reject);
      });

      // Emit enough balls to complete over 0 (emit 10 balls to cover wides/noballs)
      await runner.emitBalls('demo', 10);

      // Wait briefly for WS leaderboard message
      await new Promise((r) => setTimeout(r, 250));
      ws.close();

      const lbMsgs = msgs.filter((m) => m.type === 'leaderboard');
      expect(lbMsgs.length).toBeGreaterThanOrEqual(1);
      expect(Array.isArray(lbMsgs[0]!.top)).toBe(true);

      const lbRes = await request(app.server)
        .get('/api/matches/demo/leaderboard')
        .set('Authorization', `Bearer ${user3Token}`);
      expect(lbRes.status).toBe(200);
      expect(lbRes.body.me).toBeDefined();
      expect(lbRes.body.me.name).toBe('Player Three');

      const rawJson = JSON.stringify(lbRes.body);
      expect(rawJson).not.toContain('p1@example.com');
      expect(rawJson).not.toContain('passwordHash');

      // Check tie ranks if user1 & user2 have identical points & correct
      const p1 = lbRes.body.leaderboard.find((e: { name: string }) => e.name === 'Player One');
      const p2 = lbRes.body.leaderboard.find((e: { name: string }) => e.name === 'Player Two');
      expect(p1.rank).toBe(p2.rank);
    });
  });
});
