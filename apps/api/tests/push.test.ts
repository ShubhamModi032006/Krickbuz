import type { Ball } from '@krikbuzz/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as webPushNs from 'web-push';
import { buildAppWithHub } from '../src/app.js';
import { loadConfig, type AppConfig } from '../src/config.js';
import { MatchRunner } from '../src/engine/runner.js';
import { PushService, type PushSender } from '../src/services/push.js';
import { setupTestMongo, type TestMongoHandle } from './helpers/mongoTestEnv.js';

function makeBall(seq: number, wicket: Ball['wicket']): Ball {
  return {
    matchId: 'demo',
    round: 1,
    seq,
    innings: 1,
    over: 0,
    ball: seq,
    legal: true,
    runs: wicket ? 0 : 4,
    extras: { type: null, runs: 0 },
    wicket,
    batter: 'V. Kohli',
    bowler: 'P. Cummins',
    ts: new Date().toISOString(),
  };
}

describe('7d wicket push notifications', () => {
  let mongoHandle: TestMongoHandle;
  let config: AppConfig;
  let vapidPublicKey: string;

  beforeAll(async () => {
    mongoHandle = await setupTestMongo();
    const webPush =
      (webPushNs as unknown as { default?: typeof webPushNs }).default ?? webPushNs;
    const vapid = webPush.generateVAPIDKeys();
    vapidPublicKey = vapid.publicKey;
    config = loadConfig({
      NODE_ENV: 'test',
      SIM_ENABLED: 'false',
      JWT_SECRET: 'test-jwt-secret-with-more-than-32-chars!!',
      VAPID_PUBLIC_KEY: vapid.publicKey,
      VAPID_PRIVATE_KEY: vapid.privateKey,
    });
  });

  afterAll(async () => {
    await mongoHandle.cleanup();
  });

  beforeEach(async () => {
    await mongoHandle.mongo.pushSubscriptions.deleteMany({});
    await mongoHandle.mongo.balls.deleteMany({});
    await mongoHandle.mongo.counters.deleteMany({});
  });

  it('supports GET /api/push/key, POST /api/push/subscribe, and DELETE /api/push/subscribe', async () => {
    const { app } = await buildAppWithHub({ config, mongo: mongoHandle.mongo, logger: false });
    await app.ready();

    const keyRes = await request(app.server).get('/api/push/key');
    expect(keyRes.status).toBe(200);
    expect(keyRes.body).toEqual({ publicKey: vapidPublicKey, enabled: true });

    const subRes = await request(app.server)
      .post('/api/push/subscribe')
      .send({
        matchId: 'demo',
        subscription: {
          endpoint: 'https://push.example.com/sub-1',
          keys: { p256dh: 'key1', auth: 'auth1' },
        },
      });
    expect(subRes.status).toBe(201);
    expect(await mongoHandle.mongo.pushSubscriptions.countDocuments({})).toBe(1);

    const delRes = await request(app.server)
      .delete('/api/push/subscribe')
      .send({ endpoint: 'https://push.example.com/sub-1' });
    expect(delRes.status).toBe(200);
    expect(await mongoHandle.mongo.pushSubscriptions.countDocuments({})).toBe(0);

    await app.close();
  });

  it('sends one push per subscription on wicket, none on non-wicket, and removes 410 subscriptions', async () => {
    const now = new Date();
    await mongoHandle.mongo.pushSubscriptions.insertMany([
      {
        matchId: 'demo',
        endpoint: 'https://push.example.com/live',
        keys: { p256dh: 'p1', auth: 'a1' },
        createdAt: now,
        updatedAt: now,
      },
      {
        matchId: 'demo',
        endpoint: 'https://push.example.com/gone',
        keys: { p256dh: 'p2', auth: 'a2' },
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const sent: Array<{ endpoint: string; payload: string }> = [];
    const sender: PushSender = {
      async send(sub, payload) {
        if (sub.endpoint.endsWith('/gone')) {
          const err = new Error('Gone') as Error & { statusCode: number };
          err.statusCode = 410;
          throw err;
        }
        sent.push({ endpoint: sub.endpoint, payload });
      },
    };

    const pushService = new PushService(mongoHandle.mongo, sender);
    const nonWicket = makeBall(1, null);
    await mongoHandle.mongo.balls.insertOne({ ...nonWicket });
    await pushService.notifyWicket(nonWicket);
    expect(sent).toHaveLength(0);

    const wicketBall = makeBall(2, { kind: 'bowled', playerOut: 'V. Kohli' });
    await mongoHandle.mongo.balls.insertOne({ ...wicketBall });
    await pushService.notifyWicket(wicketBall);

    expect(sent).toHaveLength(1);
    expect(sent[0]?.endpoint).toBe('https://push.example.com/live');
    const parsed = JSON.parse(sent[0]!.payload) as { body: string };
    expect(parsed.body).toBe('WICKET! V. Kohli out, 4/1 after 0.2');

    // 410 subscription should be deleted
    const remaining = await mongoHandle.mongo.pushSubscriptions.find({}).toArray();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.endpoint).toBe('https://push.example.com/live');
  });

  it('a hanging push sender does not delay ball emission', async () => {
    await mongoHandle.mongo.pushSubscriptions.insertOne({
      matchId: 'demo',
      endpoint: 'https://push.example.com/slow',
      keys: { p256dh: 'p1', auth: 'a1' },
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const slowSender: PushSender = {
      async send() {
        await new Promise((resolve) => setTimeout(resolve, 3000));
      },
    };

    const runner = new MatchRunner(mongoHandle.mongo, {
      seed: 42,
      pushService: new PushService(mongoHandle.mongo, slowSender),
    });

    const start = Date.now();
    await runner.emitBalls('demo', 30);
    const elapsedMs = Date.now() - start;
    expect(elapsedMs).toBeLessThan(1500);
  });
});
