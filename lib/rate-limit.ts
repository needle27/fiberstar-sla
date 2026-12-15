import { getRedis, hasRedis, redisKey } from "./redis";

const LIMIT = 5;
const WINDOW_SEC = 600;

/**
 * Batasi percobaan login per alamat IP.
 * Tanpa Redis (dev lokal) pembatasan dilewati supaya tidak menghalangi pengembangan.
 */
export async function tooManyAttempts(ip: string): Promise<boolean> {
  if (!hasRedis()) return false;
  const key = redisKey(`fiberstar:login-fail:${ip}`);
  const count = await getRedis().get<number>(key);
  return typeof count === "number" && count >= LIMIT;
}

export async function recordFailure(ip: string): Promise<void> {
  if (!hasRedis()) return;
  const key = redisKey(`fiberstar:login-fail:${ip}`);
  const count = await getRedis().incr(key);
  if (count === 1) await getRedis().expire(key, WINDOW_SEC);
}

export async function clearFailures(ip: string): Promise<void> {
  if (!hasRedis()) return;
  await getRedis().del(redisKey(`fiberstar:login-fail:${ip}`));
}
