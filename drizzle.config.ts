import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

/**
 * An explicitly-set environment variable must win over the dotenv files.
 *
 * Loading `.env.local` with `override: true` silently redirected
 * `DATABASE_URL=… drizzle-kit migrate` at the wrong database and then reported
 * success — which is exactly the failure mode a migration tool must not have.
 */
const explicitDatabaseUrl = process.env.DATABASE_URL;

config({ path: ".env" });
config({ path: ".env.local", override: true });

if (explicitDatabaseUrl) process.env.DATABASE_URL = explicitDatabaseUrl;

export default defineConfig({
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url:
      process.env.DATABASE_URL ??
      "postgresql://jobhunter:jobhunter@127.0.0.1:5433/jobhunter",
  },
  strict: true,
  verbose: true,
});
