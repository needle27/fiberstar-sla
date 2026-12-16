import { storageBackend, dataNamespace } from "./backend";
import { query } from "./postgres";
import { getRedis, hasRedis, redisKey } from "./redis";

const LIMIT = 5;
const WINDOW_MS = 10 * 60 * 1000;
const WINDOW_SEC = 600;
const NS = dataNamespace();

type AttemptRow = { fail_count: number; first_failed_at: string | number; blocked_until: string | number };

function asNum(v: string | number | null | undefined) {
  const n = typeof v === "number" ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function shouldSkip() {
  return storageBackend() === "file";
}
function useRedisLimiter() {
  return storageBackend() === "redis";
}

async function cleanupExpired(ip: string, now: number) {
  await query(
    `delete from login_attempts where namespace = $1 and ip = $2 and blocked_until < $3 and updated_at < $3`,
    [NS, ip, now - WINDOW_MS],
  );
}

export async function tooManyAttempts(ip: string): Promise<boolean> {
  if (shouldSkip()) return false;
  if (useRedisLimiter()) {
    if (!hasRedis()) return false;
    try {
      const count = await getRedis().get<number>(redisKey(`fiberstar:login-fail:${ip}`));
      return typeof count === "number" && count >= LIMIT;
    } catch { throw new Error("Login rate limiter unavailable"); }
  }
  const now = Date.now();
  try {
    await cleanupExpired(ip, now);
    const res = await query<AttemptRow>(
      `select fail_count, first_failed_at, blocked_until from login_attempts where namespace = $1 and ip = $2`,
      [NS, ip],
    );
    const row = res.rows[0];
    if (!row) return false;
    const blockedUntil = asNum(row.blocked_until);
    if (blockedUntil > now && asNum(row.fail_count) >= LIMIT) return true;
    if (asNum(row.first_failed_at) > 0 && now - asNum(row.first_failed_at) >= WINDOW_MS) {
      await query(`delete from login_attempts where namespace = $1 and ip = $2`, [NS, ip]);
    }
    return false;
  } catch {
    throw new Error("Login rate limiter unavailable");
  }
}

export async function recordFailure(ip: string): Promise<void> {
  if (shouldSkip()) return;
  if (useRedisLimiter()) {
    if (!hasRedis()) return;
    try {
      const key = redisKey(`fiberstar:login-fail:${ip}`);
      const count = await getRedis().incr(key);
      if (count === 1) await getRedis().expire(key, WINDOW_SEC);
      return;
    } catch { throw new Error("Login rate limiter unavailable"); }
  }
  const now = Date.now();
  try {
    await query(
      // Explicit bigint casts: `$3 + $4` with two untyped parameters makes Postgres
      // report "operator is not unique: unknown + unknown" and breaks failure tracking.
      `insert into login_attempts (namespace, ip, fail_count, first_failed_at, blocked_until, updated_at)
       values ($1, $2, 1, $3::bigint, $3::bigint + $4::bigint, $3::bigint)
       on conflict (namespace, ip) do update set
         fail_count = case
           when login_attempts.blocked_until > $3::bigint and login_attempts.fail_count >= $5 then login_attempts.fail_count
           when ($3::bigint - login_attempts.first_failed_at) >= $4::bigint then 1
           else login_attempts.fail_count + 1
         end,
         first_failed_at = case
           when login_attempts.blocked_until > $3::bigint and login_attempts.fail_count >= $5 then login_attempts.first_failed_at
           when ($3::bigint - login_attempts.first_failed_at) >= $4::bigint then $3::bigint
           else login_attempts.first_failed_at
         end,
         blocked_until = case
           when login_attempts.blocked_until > $3::bigint and login_attempts.fail_count >= $5 then login_attempts.blocked_until
           when ($3::bigint - login_attempts.first_failed_at) >= $4::bigint then $3::bigint + $4::bigint
           when login_attempts.fail_count + 1 >= $5 then login_attempts.first_failed_at + $4::bigint
           else login_attempts.first_failed_at + $4::bigint
         end,
         updated_at = $3::bigint`,
      [NS, ip, now, WINDOW_MS, LIMIT],
    );
    if (Math.random() < 0.02) {
      await query(`delete from login_attempts where namespace = $1 and blocked_until < $2`, [NS, now - WINDOW_MS]).catch(() => {});
    }
  } catch {
    throw new Error("Login rate limiter unavailable");
  }
}

export async function clearFailures(ip: string): Promise<void> {
  if (shouldSkip()) return;
  if (useRedisLimiter()) {
    if (!hasRedis()) return;
    try { await getRedis().del(redisKey(`fiberstar:login-fail:${ip}`)); return; }
    catch { throw new Error("Login rate limiter unavailable"); }
  }
  try {
    await query(`delete from login_attempts where namespace = $1 and ip = $2`, [NS, ip]);
  } catch {
    throw new Error("Login rate limiter unavailable");
  }
}
