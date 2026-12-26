import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { Ball } from '@krikbuzz/shared';
import { FakeLlmProvider, LlmError } from '../src/ai/llm.js';
import { SummaryService } from '../src/ai/summary.js';
import { buildAppWithHub } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { InMemoryBus } from '../src/realtime/bus.js';
import { setupTestMongo, type TestMongoHandle } from './helpers/mongoTestEnv.js';

const INNINGS_BALLS: Ball[] = [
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
    runs: 6,
    extras: { type: null, runs: 0 },
    wicket: null,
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
    runs: 0,
    extras: { type: null, runs: 0 },
    wicket: { kind: 'bowled', playerOut: 'R. Sharma' },
    batter: 'R. Sharma',
    bowler: 'M. Starc',
    ts: '2026-01-01T00:00:03.000Z',
  },
];

describe('Stage 5d: Innings Summary (G2)', () => {
  let mongoHandle: TestMongoHandle;
  let bus: InMemoryBus;
  let fakeLlm: FakeLlmProvider;
  let summaryService: SummaryService;
  let app: Awaited<ReturnType<typeof buildAppWithHub>>['app'];
  let baseUrl: string;

  beforeAll(async () => {
    mongoHandle = await setupTestMongo();
    bus = new InMemoryBus();
    fakeLlm = new FakeLlmProvider();
    summaryService = new SummaryService(mongoHandle.mongo, bus, fakeLlm, 2000);

    const config = loadConfig({
      NODE_ENV: 'test',
      SIM_ENABLED: 'false',
      JWT_SECRET: 'test-jwt-secret-key-at-least-16-chars',
    });

    const built = await buildAppWithHub({
      config,
      mongo: mongoHandle.mongo,
      bus,
      logger: false,
    });
    app = built.app;
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address() as AddressInfo;
    baseUrl = `ws://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (bus) await bus.close();
    if (mongoHandle) await mongoHandle.cleanup();
  });

  beforeEach(async () => {
    await mongoHandle.mongo.balls.deleteMany({ matchId: 'demo' });
    await mongoHandle.mongo.summaries.deleteMany({ matchId: 'demo' });
    await mongoHandle.mongo.balls.insertMany(INNINGS_BALLS);
  });

  it('generates exactly 3 highlights, is idempotent, and falls back to templates when LLM fails', async () => {
    fakeLlm.setScript({ failWith: new LlmError('LLM_UNAVAILABLE', 'down') });

    const ws = new WebSocket(`${baseUrl}/ws?matchId=demo&since=0`);
    const msgs: Array<{ type: string; highlights?: string[] }> = [];
    await new Promise<void>((resolve, reject) => {
      ws.on('message', (d) =>
        msgs.push(JSON.parse(d.toString()) as { type: string; highlights?: string[] })
      );
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    await new Promise((r) => setTimeout(r, 60));

    const [s1, s2] = await Promise.all([
      summaryService.generateAndPublish('demo', 1, 1),
      summaryService.generateAndPublish('demo', 1, 1),
    ]);

    expect(s1).not.toBeNull();
    expect(s2).not.toBeNull();
    expect(s1!.highlights).toHaveLength(3);
    expect(s1!.source).toBe('template');

    await new Promise((r) => setTimeout(r, 80));
    ws.close();

    const count = await mongoHandle.mongo.summaries.countDocuments({
      matchId: 'demo',
      round: 1,
      innings: 1,
    });
    expect(count).toBe(1);

    const sumMsgs = msgs.filter((m) => m.type === 'summary');
    expect(sumMsgs).toHaveLength(1);
    expect(sumMsgs[0]!.highlights).toHaveLength(3);

    const getRes = await request(app.server).get('/api/matches/demo/summaries');
    expect(getRes.status).toBe(200);
    expect(getRes.body.summaries).toHaveLength(1);
    expect(getRes.body.summaries[0].highlights).toHaveLength(3);
  });

  it('rejects invented numbers from LLM and uses template fallback', async () => {
    fakeLlm.setScript({
      failWith: null,
      textHandler: () =>
        JSON.stringify({
          headline: 'Sharma scores 999 runs!',
          highlights: ['Highlight 1 with 888', 'Highlight 2', 'Highlight 3'],
        }),
    });

    const doc = await summaryService.generateAndPublish('demo', 1, 1);
    expect(doc?.source).toBe('template');
    expect(doc?.headline).not.toContain('999');
  });
});
