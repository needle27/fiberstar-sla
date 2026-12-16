export type StorageBackend = "postgres" | "redis" | "file";

export function storageBackend(): StorageBackend {
  const requested = (process.env.STORAGE_BACKEND ?? "").trim().toLowerCase();
  if (requested === "postgres" || requested === "redis" || requested === "file") return requested;

  // Backward-compatible default for transition: existing Redis envs keep working.
  const hasRedis = !!(process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL) &&
    !!(process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN);
  if (hasRedis) return "redis";
  if (process.env.DATABASE_URL) return "postgres";
  return "file";
}

export function usePostgres() {
  return storageBackend() === "postgres";
}

export function useRedisBackend() {
  return storageBackend() === "redis";
}

export function useFileBackend() {
  return storageBackend() === "file";
}

/**
 * Separate preview/production data when a single database is shared.
 * For Postgres this is stored as the row namespace; for Redis it prefixes keys.
 */
export function dataNamespace() {
  const explicit = process.env.DATA_NAMESPACE?.trim() || process.env.REDIS_NAMESPACE?.trim();
  if (explicit) return explicit;
  if (process.env.VERCEL_ENV === "preview") return "preview";
  if (process.env.VERCEL_ENV === "production") return "production";
  return process.env.NODE_ENV === "production" ? "production" : "dev";
}

export function assertServerOnlyStorageConfig() {
  // DATABASE_URL is server-only by convention (not NEXT_PUBLIC_). This guard documents intent.
  if (process.env.NEXT_PUBLIC_DATABASE_URL) {
    throw new Error("NEXT_PUBLIC_DATABASE_URL must not be set; DATABASE_URL must be server-only");
  }
}
