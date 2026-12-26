import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { Ball } from '@krikbuzz/shared';
import { CommentaryQueue, validateCommentaryOutput } from '../src/ai/commentary.js';
import { FakeLlmProvider } from '../src/ai/llm.js';
import { buildAppWithHub } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { MatchRunner } from '../src/engine/runner.js';
import { InMemoryBus } from '../src/realtime/bus.js';
import { setupTestMongo, type TestMongoHandle } from './helpers/mongoTestEnv.js';

describe('Stage 5b: Non-blocking AI Commentary', () => {
  let mongoHandle: TestMongoHandle;
  let bus: InMemoryBus;
  let fakeLlm: FakeLlmProvider;
  let commentaryQueue: CommentaryQueue;
  let runner: MatchRunner;
  let app: Awaited<ReturnType<typeof buildAppWithHub>>['app'];
  let baseUrl: string;

  beforeAll(async () => {
    mongoHandle = await setupTestMongo();
    bus = new InMemoryBus();
    fakeLlm = new FakeLlmProvider({
      textHandler: (req) => {
        const b = JSON.parse(req.user) as { batter: string; bowler: string; runs: number };
        return `${b.batter} faces ${b.bowler} for ${b.runs} runs.`;
      },
    });
    commentaryQueue = new CommentaryQueue(mongoHandle.mongo, bus, fakeLlm, 200);
    runner = new MatchRunner(mongoHandle.mongo, {
      intervalMs: 60000,
      seed: 333,
      bus,
      commentaryQueue,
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
      logger: false,
    });
    app = built.app;
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address() as AddressInfo;
    baseUrl = `ws://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    if (commentaryQueue) await commentaryQueue.stop();
    if (runner) await runner.stop();
    if (app) await app.close();
    if (bus) await bus.close();
    if (mongoHandle) await mongoHandle.cleanup();
  });

  beforeEach(async () => {
    await mongoHandle.mongo.balls.deleteMany({ matchId: 'demo' });
    await mongoHandle.mongo.counters.deleteMany({ _id: 'demo' });
    runner.clearCachedState('demo');
    fakeLlm.setScript({
      delayMs: 0,
      failWith: null,
      textHandler: (req) => {
        const b = JSON.parse(req.user) as { batter: string; bowler: string; runs: number };
        return `${b.batter} faces ${b.bowler} for ${b.runs} runs.`;
      },
    });
  });

  it('validates output and rejects invented numbers or other player names', () => {
    const ball: Ball = {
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
      ts: new Date().toISOString(),
    };

    expect(validateCommentaryOutput('FOUR! Sharma drives Starc for 4 runs.', ball)).toBe(true);
    // Invented score 150
    expect(validateCommentaryOutput('Sharma hits Starc for 4, team reaches 150!', ball)).toBe(false);
    // Wrong player name (Kohli not on this ball)
    expect(validateCommentaryOutput('Kohli drives Starc for 4 runs.', ball)).toBe(false);
    // Multiline rejected
    expect(validateCommentaryOutput('Line 1\nLine 2', ball)).toBe(false);
  });

  it('publishes ball BEFORE commentary and never delays feed when LLM hangs', async () => {
    fakeLlm.setScript({ delayMs: 10_000 }); // Exceeds 200ms timeout

    const ws = new WebSocket(`${baseUrl}/ws?matchId=demo&since=0`);
    const msgs: Array<{ type: string; seq?: number; text?: string; source?: string }> = [];
    await new Promise<void>((resolve, reject) => {
      ws.on('message', (d) =>
        msgs.push(JSON.parse(d.toString()) as { type: string; seq?: number; text?: string; source?: string })
      );
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    await new Promise((r) => setTimeout(r, 50));

    const start = Date.now();
    const emitted = await runner.emitBalls('demo', 1);
    const emitElapsed = Date.now() - start;

    expect(emitted).toHaveLength(1);
    expect(emitElapsed).toBeLessThan(200); // Ball emit did not wait for 10s or 200ms LLM

    // Wait for timeout fallback to finish
    await new Promise((r) => setTimeout(r, 350));
    ws.close();

    const ballIdx = msgs.findIndex((m) => m.type === 'ball');
    const commIdx = msgs.findIndex((m) => m.type === 'commentary');
    expect(ballIdx).toBeGreaterThan(-1);
    expect(commIdx).toBeGreaterThan(ballIdx);
    expect(msgs[commIdx]!.source).toBe('template');

    const stored = await mongoHandle.mongo.balls.findOne({ matchId: 'demo', seq: 1 });
    expect(stored?.commentary).toBe(msgs[commIdx]!.text);
    expect(stored?.commentarySource).toBe('template');
  });

  it('replaces invalid AI commentary with template and stores AI commentary when valid', async () => {
    // 1. Invalid AI output (invented number 999) -> falls back to template
    fakeLlm.setScript({
      textHandler: () => 'Amazing shot for 999 runs!',
    });
    await runner.emitBalls('demo', 1);
    await new Promise((r) => setTimeout(r, 80));

    const ball1 = await mongoHandle.mongo.balls.findOne({ matchId: 'demo', seq: 1 });
    expect(ball1?.commentarySource).toBe('template');
    expect(ball1?.commentary).toBeTruthy();

    // 2. Valid AI output -> stored as ai
    fakeLlm.setScript({
      textHandler: (req) => {
        const b = JSON.parse(req.user) as { batter: string; bowler: string; runs: number };
        return `${b.batter} plays ${b.bowler} cleanly for ${b.runs}.`;
      },
    });
    await runner.emitBalls('demo', 1);
    await new Promise((r) => setTimeout(r, 80));

    const ball2 = await mongoHandle.mongo.balls.findOne({ matchId: 'demo', seq: 2 });
    expect(ball2?.commentarySource).toBe('ai');
    expect(ball2?.commentary).toContain(ball2?.batter);
  });
});
