import type { Redis } from 'ioredis';

export interface RateLimitResult {
  allowed: boolean;
  retryAfterMs: number;
}

export interface RateLimiter {
  consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult>;
}

const REDIS_RATE_LIMIT_LUA = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("PEXPIRE", KEYS[1], ARGV[2])
end
local ttl = redis.call("PTTL", KEYS[1])
if ttl < 0 then
  redis.call("PEXPIRE", KEYS[1], ARGV[2])
  ttl = tonumber(ARGV[2])
end
if current > tonumber(ARGV[1]) then
  return { 0, ttl }
end
return { 1, 0 }
`;

export class RedisRateLimiter implements RateLimiter {
  constructor(private readonly redis: Redis) {}

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const res = (await this.redis.eval(
      REDIS_RATE_LIMIT_LUA,
      1,
      key,
      String(limit),
      String(windowMs)
    )) as [number, number];

    return {
      allowed: Number(res[0]) === 1,
      retryAfterMs: Math.max(0, Number(res[1]) || 0),
    };
  }
}

export class InMemoryRateLimiter implements RateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  async consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const t = this.now();
    const existing = this.windows.get(key);
    if (!existing || existing.resetAt <= t) {
      this.windows.set(key, { count: 1, resetAt: t + windowMs });
      return { allowed: true, retryAfterMs: 0 };
    }

    existing.count += 1;
    if (existing.count > limit) {
      return {
        allowed: false,
        retryAfterMs: Math.max(1, existing.resetAt - t),
      };
    }

    return { allowed: true, retryAfterMs: 0 };
  }
}
