import {
  createSessionEvent,
  type SessionEventPayload,
  type SessionEventType,
} from "@kytlab/shared";
import Redis from "ioredis";

import { env } from "./env";

type LocalSocket = { connectionId: string; userId: string; send: (message: string) => void };
const rooms = new Map<string, Set<LocalSocket>>();
const publisher = new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
const subscriber = new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
let ready = false;

async function ensureRedis() {
  if (ready || !publisher || !subscriber) return;
  try {
    await Promise.all([publisher.connect(), subscriber.connect()]);
    await subscriber.psubscribe("session:*");
    subscriber.on("pmessage", (_pattern, channel, message) =>
      fanout(channel.slice("session:".length), message),
    );
    ready = true;
  } catch (error) {
    console.warn(
      "Redis realtime unavailable; using process-local collaboration.",
      error instanceof Error ? error.message : error,
    );
  }
}

function fanout(sessionId: string, message: string) {
  for (const socket of rooms.get(sessionId) ?? []) {
    try {
      socket.send(message);
    } catch {
      /* closed socket */
    }
  }
}

export async function publishSession(sessionId: string, type: string, payload: unknown) {
  const message = JSON.stringify({ type, payload, at: new Date().toISOString() });
  await ensureRedis();
  if (ready && publisher) await publisher.publish(`session:${sessionId}`, message);
  else fanout(sessionId, message);
}

/** Canonical publisher for validated, typed session events. */
export async function publishTypedSession<T extends SessionEventType>(
  sessionId: string,
  type: T,
  payload: SessionEventPayload<T>,
) {
  const message = JSON.stringify(createSessionEvent(type, payload));
  await ensureRedis();
  if (ready && publisher) await publisher.publish(`session:${sessionId}`, message);
  else fanout(sessionId, message);
}

export async function onlineUsers(sessionId: string) {
  await ensureRedis();
  if (!ready || !publisher)
    return [...new Set([...(rooms.get(sessionId) ?? [])].map((socket) => socket.userId))];
  const key = `presence:${sessionId}`;
  const now = Date.now();
  await publisher.zremrangebyscore(key, 0, now);
  const entries = await publisher.zrangebyscore(key, now + 1, "+inf");
  return [...new Set(entries.map((entry) => entry.split(":", 1)[0]))];
}

async function broadcastPresence(sessionId: string) {
  await publishTypedSession(sessionId, "presence.updated", {
    userIds: await onlineUsers(sessionId),
  });
}

export async function registerSocket(
  sessionId: string,
  userId: string,
  send: (message: string) => void,
) {
  const socket = { connectionId: crypto.randomUUID(), userId, send };
  const room = rooms.get(sessionId) ?? new Set<LocalSocket>();
  room.add(socket);
  rooms.set(sessionId, room);
  await refreshPresence(sessionId, socket);
  await broadcastPresence(sessionId);
  return socket;
}

export async function refreshPresence(sessionId: string, socket: LocalSocket) {
  await ensureRedis();
  if (ready && publisher) {
    const key = `presence:${sessionId}`;
    await publisher.zadd(key, Date.now() + 120_000, `${socket.userId}:${socket.connectionId}`);
    await publisher.expire(key, 180);
  }
}

export async function unregisterSocket(sessionId: string, socket: LocalSocket) {
  rooms.get(sessionId)?.delete(socket);
  if (rooms.get(sessionId)?.size === 0) rooms.delete(sessionId);
  await ensureRedis();
  if (ready && publisher)
    await publisher.zrem(`presence:${sessionId}`, `${socket.userId}:${socket.connectionId}`);
  await broadcastPresence(sessionId);
}

export async function redisReady() {
  await ensureRedis();
  return ready;
}
