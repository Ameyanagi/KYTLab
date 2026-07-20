import Redis from "ioredis";

import { env } from "./env";
import { PublicError } from "./http";

const redis = new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
const local = new Map<string, { count: number; resetAt: number }>();

export async function rateLimit(key: string, maximum: number, windowSeconds = 60) {
  if (redis) {
    try {
      if (redis.status === "wait") await redis.connect();
      const count = await redis.incr(`ratelimit:${key}`);
      if (count === 1) await redis.expire(`ratelimit:${key}`, windowSeconds);
      if (count > maximum)
        throw new PublicError(429, "Too many requests. Please wait and try again.");
      return;
    } catch (error) {
      if (error instanceof PublicError) throw error;
    }
  }
  const now = Date.now();
  const current = local.get(key);
  const next =
    !current || current.resetAt <= now
      ? { count: 1, resetAt: now + windowSeconds * 1000 }
      : { ...current, count: current.count + 1 };
  local.set(key, next);
  if (next.count > maximum)
    throw new PublicError(429, "Too many requests. Please wait and try again.");
}
