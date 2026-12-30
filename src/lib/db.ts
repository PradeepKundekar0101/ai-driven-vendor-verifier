import { createClient } from "@supabase/supabase-js";
import pg from "pg";

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See .env.example.`);
  return value;
}

// Dates arrive as ISO strings, as they do from Supabase, so both paths give the same values.
pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (v) => new Date(v).toISOString());
pg.types.setTypeParser(pg.types.builtins.NUMERIC, Number);

const shared = globalThis as { pool?: pg.Pool };
/** Skips row-level security. Every query must name the organization or a row already checked against it. */
export const pool = () => (shared.pool ??= new pg.Pool({ connectionString: env("DATABASE_URL"), max: 10 }));

export type Queryable = pg.Pool | pg.PoolClient;
export const rows = async <T extends pg.QueryResultRow>(text: string, params: unknown[] = [], on: Queryable = pool()) =>
  (await on.query<T>(text, params)).rows;

export async function transaction<T>(run: (tx: pg.PoolClient) => Promise<T>): Promise<T> {
  const tx = await pool().connect();
  try {
    await tx.query("begin");
    const result = await run(tx);
    await tx.query("commit");
    return result;
  } catch (error) {
    await tx.query("rollback");
    throw error;
  } finally {
    tx.release();
  }
}

export const audit = (orgId: string, userId: string | null, action: string, target: string | null, details: unknown = null, on: Queryable = pool()) =>
  on.query("insert into audit_log (org_id, user_id, action, target, details) values ($1, $2, $3, $4, $5)", [orgId, userId, action, target, details && JSON.stringify(details)]);

/** Private file storage, with the server key. */
export const reportFiles = () =>
  createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), { auth: { persistSession: false } }).storage.from("reports");
