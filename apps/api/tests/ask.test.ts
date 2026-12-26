import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Ball } from '@krikbuzz/shared';
import { AskService, routeOfflineIntent } from '../src/ai/ask.js';
import { validateGroundedAnswer } from '../src/ai/askTools.js';
import { FakeLlmProvider, LlmError } from '../src/ai/llm.js';
import { buildAppWithHub } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { MatchDoc } from '../src/db/mongo.js';
import { InMemoryRateLimiter } from '../src/middleware/rateLimit.js';
import { ASK_GOLDEN_SET } from './askGoldenSet.js';
import { setupTestMongo, type TestMongoHandle } from './helpers/mongoTestEnv.js';

const SAMPLE_MATCH: MatchDoc = {
  _id: 'demo',
  teams: ['India', 'Australia'],
  status: 'live',
  currentInnings: 1,
  currentRound: 1,
  createdAt: new Date(),
};

const SAMPLE_BALLS: Ball[] = [
  {
    matchId: 'demo',
    round: 1,
    seq: 1,
    innings: 1,
    over: 0,
    ball: 1,
    legal: true,
    runs: 4,
    extras: { type: null, runs: 0 },
    wicket: null,
    batter: 'R. Sharma',
    bowler: 'M. Starc',
    ts: '2026-01-01T00:00:01.000Z',
  },
  {
    matchId: 'demo',
    round: 1,
    seq: 2,
    innings: 1,
    over: 0,
    ball: 2,
    legal: true,
    runs: 0,
    extras: { type: null, runs: 0 },
    wicket: { kind: 'bowled', playerOut: 'R. Sharma' },
    batter: 'R. Sharma',
    bowler: 'M. Starc',
    ts: '2026-01-01T00:00:02.000Z',
  },
  {
    matchId: 'demo',
    round: 1,
    seq: 3,
    innings: 1,
    over: 0,
    ball: 3,
    legal: true,
    runs: 6,
    extras: { type: null, runs: 0 },
    wicket: null,
    batter: 'V. Kohli',
    bowler: 'M. Starc',
    ts: '2026-01-01T00:00:03.000Z',
  },
  {
    matchId: 'demo',
    round: 1,
    seq: 4,
    innings: 1,
    over: 0,
    ball: 4,
    legal: true,
    runs: 2,
    extras: { type: null, runs: 0 },
    wicket: null,
    batter: 'Y. Jaiswal',
    bowler: 'J. Hazlewood',
    ts: '2026-01-01T00:00:04.000Z',
  },
  {
    matchId: 'demo',
    round: 1,
    seq: 5,
    innings: 1,
    over: 0,
    ball: 4,
    legal: false,
    runs: 1,
    extras: { type: 'wide', runs: 1 },
    wicket: null,
    batter: 'Y. Jaiswal',
    bowler: 'J. Hazlewood',
    ts: '2026-01-01T00:00:05.000Z',
  },
];

describe('Stage 5c: Ask the Match', () => {
  it('validates grounded answers and rejects invented numbers or unmentioned players', () => {
    const data = { runs: 13, wickets: 1, overs: '0.4', runRate: 19.5 };
    expect(validateGroundedAnswer('India is 13/1 in 0.4 overs (RR 19.5).', data, 'score?')).toBe(true);
    expect(validateGroundedAnswer('India is 130/1 in 0.4 overs.', data, 'score?')).toBe(false);
    expect(validateGroundedAnswer('Kohli scored 13 runs.', data, 'score?')).toBe(false);
  });

  it('passes all 32 golden-set questions via offline intent router', async () => {
    const downLlm = new FakeLlmProvider({ failWith: new LlmError('LLM_UNAVAILABLE', 'down') });
    const askService = new AskService(downLlm, 2000);

    for (const tc of ASK_GOLDEN_SET) {
      const res = await askService.ask(tc.question, SAMPLE_MATCH, SAMPLE_BALLS);
      if (tc.expectedTool === null) {
        expect(res.refused, `Case #${tc.id} (${tc.question}) should be refused`).toBe(true);
      } else {
        expect(res.refused, `Case #${tc.id} (${tc.question}) should not be refused`).toBe(false);
        expect(res.grounding?.tool, `Case #${tc.id}`).toBe(tc.expectedTool);
      }
    }
  });

  it('passes all 32 golden-set questions via FakeLlmProvider tool selection and falls back on hallucinated numbers', async () => {
    const fakeLlm = new FakeLlmProvider({
      toolsHandler: async (req) => {
        const routed = routeOfflineIntent(req.user);
        return routed ? { tool: routed.tool, args: routed.args } : { tool: null, args: {} };
      },
      // Intentionally return a hallucinated number 999 to verify validator replaces with render()
      textHandler: async () => 'The total is 999 runs!',
    });

    const askService = new AskService(fakeLlm, 2000);
    for (const tc of ASK_GOLDEN_SET) {
      const res = await askService.ask(tc.question, SAMPLE_MATCH, SAMPLE_BALLS);
      if (tc.expectedTool === null) {
        expect(res.refused).toBe(true);
      } else {
        expect(res.refused).toBe(false);
        expect(res.grounding?.tool).toBe(tc.expectedTool);
        expect(res.answer).not.toContain('999');
      }
    }
  });

  it('refuses gracefully when no balls are bowled yet', async () => {
    const downLlm = new FakeLlmProvider({ failWith: new LlmError('LLM_UNAVAILABLE', 'down') });
    const askService = new AskService(downLlm, 2000);
    const res = await askService.ask('What is the current score?', SAMPLE_MATCH, []);
    expect(res.refused).toBe(true);
    expect(res.answer.toLowerCase()).toContain('not available');
  });

  describe('POST /api/matches/:id/ask endpoint & rate limit', () => {
    let mongoHandle: TestMongoHandle;
    let fakeTime = 500_000;
    let app: Awaited<ReturnType<typeof buildAppWithHub>>['app'];

    beforeAll(async () => {
      mongoHandle = await setupTestMongo();
      await mongoHandle.mongo.balls.insertMany(SAMPLE_BALLS);

      const config = loadConfig({
        NODE_ENV: 'test',
        SIM_ENABLED: 'false',
        JWT_SECRET: 'test-jwt-secret-key-at-least-16-chars',
      });

      const built = await buildAppWithHub({
        config,
        mongo: mongoHandle.mongo,
        rateLimiter: new InMemoryRateLimiter(() => fakeTime),
        llm: {
          commentary: new FakeLlmProvider(),
          moderation: new FakeLlmProvider(),
          ask: new FakeLlmProvider({ failWith: new LlmError('LLM_UNAVAILABLE', 'offline') }),
        },
        logger: false,
      });
      app = built.app;
      await app.ready();
    });

    afterAll(async () => {
      if (app) await app.close();
      if (mongoHandle) await mongoHandle.cleanup();
    });

    it('returns grounded answer (200), 404 on unknown match, 400 on invalid body, and 429 after 10 req/min', async () => {
      const bad = await request(app.server).post('/api/matches/demo/ask').send({ question: '' });
      expect(bad.status).toBe(400);

      const missing = await request(app.server)
        .post('/api/matches/unknown/ask')
        .send({ question: 'score?' });
      expect(missing.status).toBe(404);

      for (let i = 0; i < 10; i++) {
        const res = await request(app.server)
          .post('/api/matches/demo/ask')
          .send({ question: 'What is the current score?' });
        expect(res.status).toBe(200);
        expect(res.body.refused).toBe(false);
        expect(res.body.answer).toContain('13/1');
      }

      const limited = await request(app.server)
        .post('/api/matches/demo/ask')
        .send({ question: 'What is the current score?' });
      expect(limited.status).toBe(429);
      expect(limited.headers['retry-after']).toBeDefined();
    });
  });
});
