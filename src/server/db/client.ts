import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { env } from "@/server/env";
import * as schema from "./schema";

/**
 * Next.js dev-mode hot reload re-evaluates modules, which would otherwise open
 * a new connection pool on every edit until Postgres refuses more.
 */
const globalForDb = globalThis as unknown as {
  jobhunterSql: ReturnType<typeof postgres> | undefined;
};

const client =
  globalForDb.jobhunterSql ?? postgres(env.DATABASE_URL, { max: 10 });

if (env.NODE_ENV !== "production") globalForDb.jobhunterSql = client;

export const db = drizzle(client, { schema });
export type Database = typeof db;
export { schema };
