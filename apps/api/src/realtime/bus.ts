import { EventEmitter } from 'node:events';
import { Redis } from 'ioredis';

export type BusHandler = (message: string) => void;
export type BusUnsubscribe = () => Promise<void>;

export interface Bus {
  publish(channel: string, message: string): Promise<void>;
  subscribe(channel: string, handler: BusHandler): Promise<BusUnsubscribe>;
  close(): Promise<void>;
}

export function matchBallsChannel(matchId: string): string {
  return `match:${matchId}:balls`;
}

export function matchLeaderboardChannel(matchId: string): string {
  return `match:${matchId}:leaderboard`;
}

export function matchChatChannel(matchId: string): string {
  return `match:${matchId}:chat`;
}

export function matchCommentaryChannel(matchId: string): string {
  return `match:${matchId}:commentary`;
}

export function matchSummaryChannel(matchId: string): string {
  return `match:${matchId}:summary`;
}

export class InMemoryBus implements Bus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(0);
  }

  async publish(channel: string, message: string): Promise<void> {
    this.emitter.emit(channel, message);
  }

  async subscribe(channel: string, handler: BusHandler): Promise<BusUnsubscribe> {
    this.emitter.on(channel, handler);
    return async () => {
      this.emitter.off(channel, handler);
    };
  }

  listenerCount(channel: string): number {
    return this.emitter.listenerCount(channel);
  }

  async close(): Promise<void> {
    this.emitter.removeAllListeners();
  }
}

export class RedisBus implements Bus {
  private readonly pub: Redis;
  private readonly sub: Redis;
  private readonly handlers = new Map<string, Set<BusHandler>>();

  constructor(redisUrl: string) {
    this.pub = new Redis(redisUrl);
    this.sub = new Redis(redisUrl);

    this.sub.on('message', (channel: string, message: string) => {
      const channelHandlers = this.handlers.get(channel);
      if (!channelHandlers) {
        return;
      }
      for (const handler of channelHandlers) {
        handler(message);
      }
    });
  }

  async publish(channel: string, message: string): Promise<void> {
    await this.pub.publish(channel, message);
  }

  async subscribe(channel: string, handler: BusHandler): Promise<BusUnsubscribe> {
    let channelHandlers = this.handlers.get(channel);
    const isFirst = !channelHandlers || channelHandlers.size === 0;
    if (!channelHandlers) {
      channelHandlers = new Set();
      this.handlers.set(channel, channelHandlers);
    }
    channelHandlers.add(handler);

    if (isFirst) {
      await this.sub.subscribe(channel);
    }

    return async () => {
      const set = this.handlers.get(channel);
      if (!set) {
        return;
      }
      set.delete(handler);
      if (set.size === 0) {
        this.handlers.delete(channel);
        await this.sub.unsubscribe(channel);
      }
    };
  }

  async close(): Promise<void> {
    this.handlers.clear();
    await Promise.allSettled([this.pub.quit(), this.sub.quit()]);
  }
}
