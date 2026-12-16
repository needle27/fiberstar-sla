import { Pool, type PoolClient, type QueryResultRow } from "pg";

let pool: Pool | null = null;

function databaseUrl() {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error("DATABASE_URL is not set");
  return url;
}

function shouldUseSsl(url: string) {
  if (process.env.DATABASE_SSL === "false") return false;
  if (process.env.DATABASE_SSL === "true") return { rejectUnauthorized: false as const };
  // Supabase pooler/direct URLs require TLS in hosted environments.
  return /supabase\.(co|com)/.test(url) || process.env.VERCEL === "1"
    ? { rejectUnauthorized: false as const }
    : false;
}

export function hasPostgres() {
  return (process.env.STORAGE_BACKEND ?? "").trim().toLowerCase() === "postgres";
}

export function getPool() {
  if (!pool) {
    const connectionString = databaseUrl();
    pool = new Pool({
      connectionString,
      // Serverless-friendly defaults; Supabase pooler should be used on Vercel.
      max: Number(process.env.PG_POOL_MAX ?? (process.env.VERCEL ? "2" : "5")),
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
      ssl: shouldUseSsl(connectionString),
    });
    pool.on("error", () => {
      // Errors are surfaced to callers on query/checkout; no console noise with secrets.
    });
  }
  return pool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(text: string, values: unknown[] = []) {
  try {
    return await getPool().query<T>(text, values);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Postgres query failed";
    throw new Error(`Database error: ${message}`);
  }
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // ignore rollback error; original error is more relevant
    }
    const message = error instanceof Error ? error.message : "Postgres transaction failed";
    // Preserve explicit application errors (conflicts/validation) by rethrowing as-is
    // when they are already Error objects with our own messages.
    if (error instanceof Error && !(message.startsWith("Database error:"))) throw error;
    throw new Error(message.startsWith("Database error:") ? message : `Database error: ${message}`);
  } finally {
    client.release();
  }
}

export async function closePool() {
  const p = pool;
  pool = null;
  if (p) await p.end().catch(() => {});
}
