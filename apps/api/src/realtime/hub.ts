import type { IncomingMessage } from 'node:http';
import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { Ball } from '@krikbuzz/shared';
import type { MongoContext } from '../db/mongo.js';
import { verifyAuthToken, type AuthUser } from '../middleware/auth.js';
import {
  matchBallsChannel,
  matchChatChannel,
  matchCommentaryChannel,
  matchLeaderboardChannel,
  matchSummaryChannel,
  type Bus,
  type BusUnsubscribe,
} from './bus.js';

const RING_BUFFER_CAPACITY = 500;
const MONGO_CHUNK_SIZE = 500;
const MAX_BUFFERED_BYTES = 1024 * 1024; // 1 MB
const WS_MAX_PAYLOAD_BYTES = 1024; // 1 KB
const DEFAULT_WS_MAX_PER_IP = 200;
const HEARTBEAT_INTERVAL_MS = 15000;
const PONG_TIMEOUT_MS = 10000;

interface ClientState {
  ws: WebSocket;
  matchId: string;
  ip: string;
  authUser?: AuthUser;
  mode: 'buffering' | 'live';
  buffer: Ball[];
  lastSent: number;
  isAlive: boolean;
  pongTimer?: NodeJS.Timeout;
  liveQueue: Promise<void>;
}

export interface WebSocketHubOptions {
  server: HttpServer;
  mongo: MongoContext;
  bus: Bus;
  jwtSecret: string;
  heartbeatIntervalMs?: number;
  pongTimeoutMs?: number;
  wsMaxPerIp?: number;
}

export class WebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly mongo: MongoContext;
  private readonly bus: Bus;
  private readonly jwtSecret: string;
  private readonly heartbeatIntervalMs: number;
  private readonly pongTimeoutMs: number;
  private readonly wsMaxPerIp: number;

  private readonly matchSockets = new Map<string, Set<ClientState>>();
  private readonly ipConnections = new Map<string, number>();
  private readonly busUnsubs = new Map<string, BusUnsubscribe>();
  private readonly subscribing = new Map<string, Promise<void>>();
  private readonly ringBuffers = new Map<string, Ball[]>();

  private heartbeatTimer: NodeJS.Timeout | undefined;
  private closed = false;

  constructor(options: WebSocketHubOptions) {
    this.mongo = options.mongo;
    this.bus = options.bus;
    this.jwtSecret = options.jwtSecret;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS;
    this.pongTimeoutMs = options.pongTimeoutMs ?? PONG_TIMEOUT_MS;
    this.wsMaxPerIp = options.wsMaxPerIp ?? DEFAULT_WS_MAX_PER_IP;

    this.wss = new WebSocketServer({ noServer: true, maxPayload: WS_MAX_PAYLOAD_BYTES });

    options.server.on('upgrade', (request, socket, head) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (url.pathname !== '/ws') {
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(request, socket, head, (ws) => {
        void this.handleConnection(ws, request, url);
      });
    });

    this.heartbeatTimer = setInterval(() => {
      this.runHeartbeat();
    }, this.heartbeatIntervalMs);
  }

  getClientCount(matchId?: string): number {
    if (matchId) {
      return this.matchSockets.get(matchId)?.size ?? 0;
    }
    let total = 0;
    for (const set of this.matchSockets.values()) {
      total += set.size;
    }
    return total;
  }

  clearRingBuffer(matchId?: string): void {
    if (matchId) {
      this.ringBuffers.delete(matchId);
    } else {
      this.ringBuffers.clear();
    }
  }

  private appendToRingBuffer(matchId: string, ball: Ball): void {
    let ring = this.ringBuffers.get(matchId);
    if (!ring) {
      ring = [];
      this.ringBuffers.set(matchId, ring);
    }
    const last = ring[ring.length - 1];
    if (last && ball.seq <= last.seq) {
      return;
    }
    ring.push(ball);
    if (ring.length > RING_BUFFER_CAPACITY) {
      ring.shift();
    }
  }

  /**
   * Serves replay balls from the in-memory 500-ball ring buffer when possible,
   * falling back to MongoDB in chunks of 500 when the gap is larger or uncached.
   */
  private async *readBallsSince(
    matchId: string,
    since: number,
    latestSeq: number
  ): AsyncGenerator<Ball[]> {
    const ring = this.ringBuffers.get(matchId);
    if (
      ring &&
      ring.length > 0 &&
      ring[0]!.seq <= since + 1 &&
      ring[ring.length - 1]!.seq >= latestSeq
    ) {
      const slice = ring.filter((b) => b.seq > since);
      if (slice.length > 0) {
        yield slice;
      }
      return;
    }

    let cursorSeq = since;
    while (true) {
      const chunk = (await this.mongo.balls
        .find({ matchId, seq: { $gt: cursorSeq } }, { projection: { _id: 0 } })
        .sort({ seq: 1 })
        .limit(MONGO_CHUNK_SIZE)
        .toArray()) as Ball[];

      if (chunk.length === 0) {
        break;
      }
      for (const b of chunk) {
        this.appendToRingBuffer(matchId, b);
      }
      yield chunk;
      cursorSeq = chunk[chunk.length - 1]!.seq;
      if (chunk.length < MONGO_CHUNK_SIZE) {
        break;
      }
    }
  }

  private async ensureBusSubscription(matchId: string): Promise<void> {
    if (this.busUnsubs.has(matchId)) {
      return;
    }
    const existingPending = this.subscribing.get(matchId);
    if (existingPending) {
      await existingPending;
      return;
    }

    const promise = (async () => {
      const unsubBalls = await this.bus.subscribe(matchBallsChannel(matchId), (raw) => {
        this.onBusBall(matchId, raw);
      });
      const unsubLb = await this.bus.subscribe(matchLeaderboardChannel(matchId), (raw) => {
        this.onBusBroadcastRaw(matchId, raw);
      });
      const unsubChat = await this.bus.subscribe(matchChatChannel(matchId), (raw) => {
        this.onBusBroadcastRaw(matchId, raw);
      });
      const unsubComm = await this.bus.subscribe(matchCommentaryChannel(matchId), (raw) => {
        this.onBusBroadcastRaw(matchId, raw);
      });
      const unsubSum = await this.bus.subscribe(matchSummaryChannel(matchId), (raw) => {
        this.onBusBroadcastRaw(matchId, raw);
      });
      const unsub: BusUnsubscribe = async () => {
        await Promise.allSettled([unsubBalls(), unsubLb(), unsubChat(), unsubComm(), unsubSum()]);
      };
      // If all clients disconnected while subscribing, unsubscribe immediately
      if ((this.matchSockets.get(matchId)?.size ?? 0) === 0) {
        await unsub();
        return;
      }
      this.busUnsubs.set(matchId, unsub);
    })();

    this.subscribing.set(matchId, promise);
    try {
      await promise;
    } finally {
      this.subscribing.delete(matchId);
    }
  }

  private onBusBall(matchId: string, raw: string): void {
    let ball: Ball;
    try {
      ball = JSON.parse(raw) as Ball;
    } catch {
      return;
    }

    this.appendToRingBuffer(matchId, ball);

    const clients = this.matchSockets.get(matchId);
    if (!clients || clients.size === 0) {
      return;
    }

    // Serialize once per broadcast
    const serialized = JSON.stringify({ type: 'ball', ...ball });

    for (const client of clients) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        continue;
      }
      if (client.mode === 'buffering') {
        client.buffer.push(ball);
        continue;
      }

      client.liveQueue = client.liveQueue.then(async () => {
        if (client.ws.readyState !== WebSocket.OPEN) {
          return;
        }
        if (ball.seq <= client.lastSent) {
          return;
        }
        if (client.lastSent > 0 && ball.seq > client.lastSent + 1) {
          await this.fillGap(client, client.lastSent, ball.seq);
        }
        if (ball.seq > client.lastSent) {
          this.sendSerialized(client, serialized, ball.seq);
        }
      });
    }
  }

  private onBusBroadcastRaw(matchId: string, raw: string): void {
    const clients = this.matchSockets.get(matchId);
    if (!clients || clients.size === 0) {
      return;
    }
    for (const client of clients) {
      if (client.ws.readyState === WebSocket.OPEN && client.mode === 'live') {
        this.sendSerialized(client, raw);
      }
    }
  }

  private async fillGap(client: ClientState, fromSeqExclusive: number, toSeqExclusive: number): Promise<void> {
    const missing = (await this.mongo.balls
      .find(
        {
          matchId: client.matchId,
          seq: { $gt: fromSeqExclusive, $lt: toSeqExclusive },
        },
        { projection: { _id: 0 } }
      )
      .sort({ seq: 1 })
      .toArray()) as Ball[];

    for (const b of missing) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        return;
      }
      if (b.seq > client.lastSent) {
        this.sendSerialized(client, JSON.stringify({ type: 'ball', ...b }), b.seq);
      }
    }
  }

  private sendSerialized(client: ClientState, payload: string, seq?: number): void {
    if (client.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    if (client.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      client.ws.close(1013, 'Slow consumer: backpressure limit exceeded');
      return;
    }
    client.ws.send(payload);
    if (seq !== undefined && seq > client.lastSent) {
      client.lastSent = seq;
    }
  }

  private async handleConnection(
    ws: WebSocket,
    request: IncomingMessage,
    url: URL
  ): Promise<void> {
    if (this.closed) {
      ws.close(1001, 'Server shutting down');
      return;
    }

    const forwardedFor = request.headers['x-forwarded-for'];
    const rawIp =
      typeof forwardedFor === 'string' && forwardedFor.length > 0
        ? forwardedFor.split(',')[0]!.trim()
        : request.socket.remoteAddress ?? 'unknown';

    const currentIpCount = this.ipConnections.get(rawIp) ?? 0;
    if (currentIpCount >= this.wsMaxPerIp) {
      ws.close(1008, 'Too many connections from this IP');
      return;
    }

    const matchId = url.searchParams.get('matchId')?.trim();
    if (!matchId) {
      ws.close(1008, 'Missing matchId');
      return;
    }

    const match = await this.mongo.matches.findOne({ _id: matchId });
    if (!match) {
      ws.close(1008, `Unknown matchId: ${matchId}`);
      return;
    }

    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }

    const rawSince = url.searchParams.get('since');
    const parsedSince =
      rawSince !== null && /^\d+$/.test(rawSince) ? Number.parseInt(rawSince, 10) : 0;

    let authUser: AuthUser | undefined;
    const token = url.searchParams.get('token');
    if (token) {
      try {
        authUser = verifyAuthToken(token, this.jwtSecret);
      } catch {
        // Ball feed is public; ignore invalid optional token
      }
    }

    const client: ClientState = {
      ws,
      matchId,
      ip: rawIp,
      authUser,
      mode: 'buffering',
      buffer: [],
      lastSent: parsedSince,
      isAlive: true,
      liveQueue: Promise.resolve(),
    };

    this.ipConnections.set(rawIp, (this.ipConnections.get(rawIp) ?? 0) + 1);

    // (a) Register socket in buffering mode and subscribe BEFORE reading Mongo
    let set = this.matchSockets.get(matchId);
    if (!set) {
      set = new Set();
      this.matchSockets.set(matchId, set);
    }
    set.add(client);

    ws.on('message', () => {
      ws.close(1003, 'Unexpected client message');
    });

    ws.on('pong', () => {
      client.isAlive = true;
      if (client.pongTimer) {
        clearTimeout(client.pongTimer);
        client.pongTimer = undefined;
      }
    });

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) {
        return;
      }
      cleaned = true;
      if (client.pongTimer) {
        clearTimeout(client.pongTimer);
        client.pongTimer = undefined;
      }
      const nextIpCount = (this.ipConnections.get(rawIp) ?? 1) - 1;
      if (nextIpCount <= 0) {
        this.ipConnections.delete(rawIp);
      } else {
        this.ipConnections.set(rawIp, nextIpCount);
      }
      const matchSet = this.matchSockets.get(matchId);
      if (matchSet) {
        matchSet.delete(client);
        if (matchSet.size === 0) {
          this.matchSockets.delete(matchId);
          const unsub = this.busUnsubs.get(matchId);
          if (unsub) {
            this.busUnsubs.delete(matchId);
            void unsub();
          }
        }
      }
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);

    await this.ensureBusSubscription(matchId);

    if (ws.readyState !== WebSocket.OPEN) {
      cleanup();
      return;
    }

    const latestDoc = await this.mongo.balls
      .find({ matchId }, { projection: { seq: 1, _id: 0 } })
      .sort({ seq: -1 })
      .limit(1)
      .toArray();
    const latestSeq = latestDoc[0]?.seq ?? 0;

    // Send hello
    this.sendSerialized(
      client,
      JSON.stringify({ type: 'hello', matchId, lastSeq: latestSeq })
    );

    // Edge case: client's since > latestSeq (e.g. DB reset) -> resync from 0
    let effectiveSince = parsedSince;
    if (parsedSince > latestSeq) {
      effectiveSince = 0;
      client.lastSent = 0;
      this.sendSerialized(
        client,
        JSON.stringify({ type: 'resync', lastSeq: latestSeq })
      );
    }

    // (b) Read balls with seq > effectiveSince in chunks of 500
    for await (const chunk of this.readBallsSince(matchId, effectiveSince, latestSeq)) {
      if (ws.readyState !== WebSocket.OPEN) {
        cleanup();
        return;
      }
      for (const b of chunk) {
        if (b.seq > client.lastSent) {
          this.sendSerialized(client, JSON.stringify({ type: 'ball', ...b }), b.seq);
        }
      }
    }

    // (c) Flush buffer sorted by seq, skipping seq <= lastSent
    client.buffer.sort((a, b) => a.seq - b.seq);
    for (const b of client.buffer) {
      if (ws.readyState !== WebSocket.OPEN) {
        cleanup();
        return;
      }
      if (b.seq > client.lastSent) {
        if (client.lastSent > 0 && b.seq > client.lastSent + 1) {
          await this.fillGap(client, client.lastSent, b.seq);
        }
        if (b.seq > client.lastSent) {
          this.sendSerialized(client, JSON.stringify({ type: 'ball', ...b }), b.seq);
        }
      }
    }
    client.buffer = [];

    // (d) Switch to live mode
    client.mode = 'live';
  }

  private runHeartbeat(): void {
    for (const set of this.matchSockets.values()) {
      for (const client of set) {
        if (client.ws.readyState !== WebSocket.OPEN) {
          continue;
        }
        client.isAlive = false;
        client.ws.ping();
        if (client.pongTimer) {
          clearTimeout(client.pongTimer);
        }
        client.pongTimer = setTimeout(() => {
          if (!client.isAlive) {
            client.ws.terminate();
          }
        }, this.pongTimeoutMs);
      }
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }

    for (const set of this.matchSockets.values()) {
      for (const client of set) {
        if (client.pongTimer) {
          clearTimeout(client.pongTimer);
          client.pongTimer = undefined;
        }
        if (client.ws.readyState === WebSocket.OPEN || client.ws.readyState === WebSocket.CONNECTING) {
          client.ws.close(1001, 'Server shutting down');
        }
      }
      set.clear();
    }
    this.matchSockets.clear();
    this.ipConnections.clear();

    for (const ws of this.wss.clients) {
      ws.terminate();
    }

    const unsubs = Array.from(this.busUnsubs.values());
    this.busUnsubs.clear();
    await Promise.allSettled(unsubs.map((fn) => fn()));

    await Promise.race([
      new Promise<void>((resolve) => {
        this.wss.close(() => resolve());
      }),
      new Promise<void>((resolve) => setTimeout(resolve, 200)),
    ]);
  }
}
