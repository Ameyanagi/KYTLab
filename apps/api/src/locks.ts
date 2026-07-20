import Redis from "ioredis";

import { env } from "./env";
import { PublicError } from "./http";

const redis = new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
const local = new Map<string, number>();

export async function withLock<T>(
  key: string,
  seconds: number,
  work: () => Promise<T>,
): Promise<T> {
  const token = crypto.randomUUID();
  if (redis) {
    try {
      if (redis.status === "wait") await redis.connect();
      const acquired = await redis.set(`lock:${key}`, token, "EX", seconds, "NX");
      if (!acquired) throw new PublicError(409, "An AI review is already running for this round.");
      try {
        return await work();
      } finally {
        await redis.eval(
          "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
          1,
          `lock:${key}`,
          token,
        );
      }
    } catch (error) {
      if (error instanceof PublicError) throw error;
    }
  }
  const now = Date.now();
  if ((local.get(key) ?? 0) > now)
    throw new PublicError(409, "An AI review is already running for this round.");
  local.set(key, now + seconds * 1000);
  try {
    return await work();
  } finally {
    if (local.get(key) === now + seconds * 1000) local.delete(key);
  }
}
