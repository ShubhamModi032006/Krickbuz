import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { Ball } from '@krikbuzz/shared';
import { buildAppWithHub } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { InMemoryLeaderLock } from '../src/engine/leader.js';
import { MatchRunner } from '../src/engine/runner.js';
import { InMemoryBus, matchBallsChannel } from '../src/realtime/bus.js';
import { setupTestMongo, type TestMongoHandle } from './helpers/mongoTestEnv.js';

interface WsMsg {
  type: string;
  seq?: number;
  lastSeq?: number;
  matchId?: string;
}

function connectWs(url: string): Promise<{
  ws: WebSocket;
  messages: WsMsg[];
  waitForCount: (count: number, timeoutMs?: number) => Promise<WsMsg[]>;
  waitForClose: (timeoutMs?: number) => Promise<{ code: number; reason: string }>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: WsMsg[] = [];
    const waiters: Array<() => void> = [];

    ws.on('message', (data) => {
      messages.push(JSON.parse(data.toString()) as WsMsg);
      const pending = waiters.splice(0, waiters.length);
      for (const fn of pending) {
        fn();
      }
    });

    const waitForCount = (count: number, timeoutMs = 5000): Promise<WsMsg[]> => {
      if (messages.length >= count) {
        return Promise.resolve([...messages]);
      }
      return new Promise((res, rej) => {
        const timer = setTimeout(() => {
          rej(new Error(`Timed out waiting for ${count} messages (got ${messages.length})`));
        }, timeoutMs);
        const check = () => {
          if (messages.length >= count) {
            clearTimeout(timer);
            res([...messages]);
          } else {
            waiters.push(check);
          }
        };
        waiters.push(check);
      });
    };

    const waitForClose = (timeoutMs = 5000): Promise<{ code: number; reason: string }> => {
      if (ws.readyState === WebSocket.CLOSED) {
        return Promise.resolve({ code: 1006, reason: '' });
      }
      return new Promise((res, rej) => {
        const timer = setTimeout(() => rej(new Error('Timed out waiting for WS close')), timeoutMs);
        ws.once('close', (code, reason) => {
          clearTimeout(timer);
          res({ code, reason: reason.toString() });
        });
      });
    };

    ws.once('open', () => resolve({ ws, messages, waitForCount, waitForClose }));
    ws.once('error', reject);
  });
}

describe('Stage 3 Realtime & WebSocketHub', () => {
  let mongoHandle: TestMongoHandle;
  let bus: InMemoryBus;
  let runner: MatchRunner;
  let baseUrl: string;
  let clearHubCache: () => void;
  let closeApp: () => Promise<void>;

  beforeAll(async () => {
    mongoHandle = await setupTestMongo();
    bus = new InMemoryBus();
    runner = new MatchRunner(mongoHandle.mongo, {
      intervalMs: 60000,
      seed: 42,
      bus,
      instanceId: 'test-1',
    });

    const config = loadConfig({
      NODE_ENV: 'test',
      SIM_ENABLED: 'false',
      JWT_SECRET: 'test-jwt-secret-key-at-least-16-chars',
    });

    const { app, hub } = await buildAppWithHub({
      config,
      mongo: mongoHandle.mongo,
      bus,
      runner,
      logger: false,
    });

    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address() as AddressInfo;
    baseUrl = `ws://127.0.0.1:${addr.port}`;
    clearHubCache = () => {
      hub.clearRingBuffer('demo');
      runner.clearCachedState('demo');
    };
    closeApp = async () => {
      await runner.stop();
      await app.close();
      await bus.close();
    };
  });

  afterAll(async () => {
    if (closeApp) await closeApp();
    if (mongoHandle) await mongoHandle.cleanup();
  });

  beforeEach(async () => {
    await mongoHandle.mongo.balls.deleteMany({ matchId: 'demo' });
    await mongoHandle.mongo.counters.deleteMany({ _id: 'demo' });
    clearHubCache();
  });

  it('connects with since=0, receives stored balls in order then live ones', async () => {
    const freshRunner = new MatchRunner(mongoHandle.mongo, { seed: 101, bus });
    await freshRunner.emitBalls('demo', 3);

    const client = await connectWs(`${baseUrl}/ws?matchId=demo&since=0`);
    const initial = await client.waitForCount(4); // hello + 3 balls
    expect(initial[0]).toEqual({ type: 'hello', matchId: 'demo', lastSeq: 3 });
    expect(initial.slice(1).map((m) => m.seq)).toEqual([1, 2, 3]);

    // Emit 2 live balls
    await freshRunner.emitBalls('demo', 2);
    const afterLive = await client.waitForCount(6);
    expect(afterLive.slice(4).map((m) => m.seq)).toEqual([4, 5]);

    client.ws.close();
    await client.waitForClose();
  });

  it('connects with since=N and gets exactly seq N+1.. in order with no duplicates', async () => {
    const freshRunner = new MatchRunner(mongoHandle.mongo, { seed: 102, bus });
    await freshRunner.emitBalls('demo', 5);

    const client = await connectWs(`${baseUrl}/ws?matchId=demo&since=3`);
    const msgs = await client.waitForCount(3); // hello + seq 4, 5
    expect(msgs[0]).toEqual({ type: 'hello', matchId: 'demo', lastSeq: 5 });
    expect(msgs.slice(1).map((m) => m.seq)).toEqual([4, 5]);

    client.ws.close();
    await client.waitForClose();
  });

  it('buffers balls published during replay without loss, duplication, or reordering', async () => {
    const freshRunner = new MatchRunner(mongoHandle.mongo, { seed: 103, bus });
    await freshRunner.emitBalls('demo', 4);

    // Intercept mongo.balls.find to publish seq 5 & 6 mid-replay
    const origFind = mongoHandle.mongo.balls.find.bind(mongoHandle.mongo.balls);
    let injected = false;
    mongoHandle.mongo.balls.find = ((...args: Parameters<typeof origFind>) => {
      const cursor = origFind(...args);
      const origToArray = cursor.toArray.bind(cursor);
      cursor.toArray = async () => {
        const res = await origToArray();
        if (!injected && res.length > 0) {
          injected = true;
          // Simulate live balls arriving while replay is in progress
          const ball5: Ball = {
            ...(res[0] as Ball),
            seq: 5,
            ts: new Date().toISOString(),
          };
          const ball6: Ball = {
            ...(res[0] as Ball),
            seq: 6,
            ts: new Date().toISOString(),
          };
          await bus.publish(matchBallsChannel('demo'), JSON.stringify(ball5));
          await bus.publish(matchBallsChannel('demo'), JSON.stringify(ball6));
        }
        return res;
      };
      return cursor;
    }) as typeof origFind;

    try {
      const client = await connectWs(`${baseUrl}/ws?matchId=demo&since=0`);
      const msgs = await client.waitForCount(7); // hello + seq 1..6
      expect(msgs.slice(1).map((m) => m.seq)).toEqual([1, 2, 3, 4, 5, 6]);
      client.ws.close();
      await client.waitForClose();
    } finally {
      mongoHandle.mongo.balls.find = origFind;
    }
  });

  it('triggers resync when since > latestSeq and replays from 0', async () => {
    const freshRunner = new MatchRunner(mongoHandle.mongo, { seed: 104, bus });
    await freshRunner.emitBalls('demo', 2);

    const client = await connectWs(`${baseUrl}/ws?matchId=demo&since=99`);
    const msgs = await client.waitForCount(4); // hello + resync + 2 balls
    expect(msgs[0]).toEqual({ type: 'hello', matchId: 'demo', lastSeq: 2 });
    expect(msgs[1]).toEqual({ type: 'resync', lastSeq: 2 });
    expect(msgs.slice(2).map((m) => m.seq)).toEqual([1, 2]);

    client.ws.close();
    await client.waitForClose();
  });

  it('closes with code 1008 on unknown matchId', async () => {
    const client = await connectWs(`${baseUrl}/ws?matchId=nonexistent`);
    const closed = await client.waitForClose();
    expect(closed.code).toBe(1008);
  });

  it('reconnecting client receives every missed ball in order before live ones', async () => {
    const freshRunner = new MatchRunner(mongoHandle.mongo, { seed: 105, bus });
    await freshRunner.emitBalls('demo', 2);

    const c1 = await connectWs(`${baseUrl}/ws?matchId=demo&since=0`);
    const initial = await c1.waitForCount(3);
    const lastSeq = initial[initial.length - 1]!.seq!;
    expect(lastSeq).toBe(2);

    c1.ws.close();
    await c1.waitForClose();

    // Emit 3 balls while disconnected
    await freshRunner.emitBalls('demo', 3);

    const c2 = await connectWs(`${baseUrl}/ws?matchId=demo&since=${lastSeq}`);
    const replayed = await c2.waitForCount(4); // hello + 3, 4, 5
    expect(replayed.slice(1).map((m) => m.seq)).toEqual([3, 4, 5]);

    // Now emit 1 live ball
    await freshRunner.emitBalls('demo', 1);
    const withLive = await c2.waitForCount(5);
    expect(withLive.slice(1).map((m) => m.seq)).toEqual([3, 4, 5, 6]);

    c2.ws.close();
    await c2.waitForClose();
  });

  it('unsubscribes from the bus when the last client leaves', async () => {
    const channel = matchBallsChannel('demo');
    expect(bus.listenerCount(channel)).toBe(0);

    const c1 = await connectWs(`${baseUrl}/ws?matchId=demo&since=0`);
    await c1.waitForCount(1);
    expect(bus.listenerCount(channel)).toBe(1);

    const c2 = await connectWs(`${baseUrl}/ws?matchId=demo&since=0`);
    await c2.waitForCount(1);
    expect(bus.listenerCount(channel)).toBe(1);

    c1.ws.close();
    await c1.waitForClose();
    expect(bus.listenerCount(channel)).toBe(1);

    c2.ws.close();
    await c2.waitForClose();
    // Allow close cleanup microtask to settle
    await new Promise((r) => setTimeout(r, 30));
    expect(bus.listenerCount(channel)).toBe(0);
  });

  it('elects only one simulator leader and allows takeover after lock expires', async () => {
    let now = 1000;
    const lock = new InMemoryLeaderLock(() => now);

    const r1 = new MatchRunner(mongoHandle.mongo, {
      instanceId: 'api-1',
      leaderLock: lock,
      leaderTtlMs: 10000,
    });
    const r2 = new MatchRunner(mongoHandle.mongo, {
      instanceId: 'api-2',
      leaderLock: lock,
      leaderTtlMs: 10000,
    });

    expect(await r1.tickLeaderElection()).toBe(true);
    expect(await r2.tickLeaderElection()).toBe(false);
    expect(r1.getIsLeader()).toBe(true);
    expect(r2.getIsLeader()).toBe(false);

    // Advance clock past TTL without renewal -> r2 takes over
    now += 11000;
    expect(await r2.tickLeaderElection()).toBe(true);
    expect(r2.getIsLeader()).toBe(true);
    expect(await r1.tickLeaderElection()).toBe(false);
    expect(r1.getIsLeader()).toBe(false);
  });
});
