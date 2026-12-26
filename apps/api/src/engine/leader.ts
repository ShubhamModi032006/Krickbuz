import { Redis } from 'ioredis';

export interface LeaderLock {
  tryAcquire(key: string, ownerId: string, ttlMs: number): Promise<boolean>;
  renew(key: string, ownerId: string, ttlMs: number): Promise<boolean>;
  release(key: string, ownerId: string): Promise<void>;
}

const RENEW_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("pexpire", KEYS[1], ARGV[2])
else
  return 0
end
`;

const RELEASE_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

export class RedisLeaderLock implements LeaderLock {
  private readonly redis: Redis;

  constructor(redis: Redis) {
    this.redis = redis;
  }

  async tryAcquire(key: string, ownerId: string, ttlMs: number): Promise<boolean> {
    const res = await this.redis.set(key, ownerId, 'PX', ttlMs, 'NX');
    return res === 'OK';
  }

  async renew(key: string, ownerId: string, ttlMs: number): Promise<boolean> {
    const res = await this.redis.eval(RENEW_SCRIPT, 1, key, ownerId, ttlMs);
    return Number(res) === 1;
  }

  async release(key: string, ownerId: string): Promise<void> {
    await this.redis.eval(RELEASE_SCRIPT, 1, key, ownerId);
  }
}

export class InMemoryLeaderLock implements LeaderLock {
  private readonly entries = new Map<string, { ownerId: string; expiresAt: number }>();
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  async tryAcquire(key: string, ownerId: string, ttlMs: number): Promise<boolean> {
    const current = this.entries.get(key);
    const t = this.now();
    if (!current || current.expiresAt <= t) {
      this.entries.set(key, { ownerId, expiresAt: t + ttlMs });
      return true;
    }
    return false;
  }

  async renew(key: string, ownerId: string, ttlMs: number): Promise<boolean> {
    const current = this.entries.get(key);
    const t = this.now();
    if (current && current.ownerId === ownerId && current.expiresAt > t) {
      current.expiresAt = t + ttlMs;
      return true;
    }
    return false;
  }

  async release(key: string, ownerId: string): Promise<void> {
    const current = this.entries.get(key);
    if (current && current.ownerId === ownerId) {
      this.entries.delete(key);
    }
  }
}
