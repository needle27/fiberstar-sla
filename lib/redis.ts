import { Redis } from "@upstash/redis";

let client: Redis | null = null;

/**
 * Keep Vercel Preview data logically separate when the project only has one
 * Upstash database. Production retains the existing keys for compatibility.
 */
export function redisKey(key: string) {
  const namespace = process.env.REDIS_NAMESPACE?.trim() ||
    (process.env.VERCEL_ENV === "preview" ? "preview" : "");
  return namespace ? `${namespace}:${key}` : key;
}

function creds() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url, token } : null;
}

export function hasRedis() {
  return creds() !== null;
}

export function getRedis() {
  if (!client) {
    const c = creds();
    if (!c) {
      throw new Error("UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN is not set");
    }
    client = new Redis(c);
  }
  return client;
}
