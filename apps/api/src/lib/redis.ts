import { createRequire } from "node:module";
import type { Redis as RedisInstance } from "ioredis";

const require = createRequire(import.meta.url);
const RedisCtor = require("ioredis") as new (
  url: string,
  options?: { maxRetriesPerRequest?: number | null }
) => RedisInstance;

const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";

export const CANAL_PANEL = "palen:notificaciones";
export const redis: RedisInstance = new RedisCtor(REDIS_URL, {
  maxRetriesPerRequest: null,
});

export type RedisClient = RedisInstance;

redis.on("error", (err: Error) => {
  console.error("[redis] error:", err.message);
});

export async function publicarPanel(mensaje: unknown): Promise<void> {
  await redis.publish(CANAL_PANEL, JSON.stringify(mensaje));
}
