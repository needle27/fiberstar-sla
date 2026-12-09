import { Redis } from "@upstash/redis";

let client: Redis | null = null;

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
      throw new Error("UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN belum diset");
    }
    client = new Redis(c);
  }
  return client;
}
