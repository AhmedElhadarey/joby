import { z } from "zod";

/**
 * Server-only environment. Importing this from a client component is a build
 * error by design — these values must never reach the browser.
 */
/** `KEY=""` in a .env file arrives as an empty string, which is not a value. */
const blankAsUndefined = z
  .string()
  .optional()
  .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined));

const EnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://jobhunter:jobhunter@127.0.0.1:5433/jobhunter"),
  AI_PROVIDER: z.enum(["claude-cli", "anthropic", "fixture"]).default("claude-cli"),
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default("claude-opus-5"),
  UPLOAD_DIR: z.string().default("./uploads"),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
  /**
   * Which job sources to run, comma separated. `.env` files hand back empty
   * strings for unset keys, so blanks are treated as absent throughout.
   */
  JOB_SOURCES: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? "arbeitnow,remoteok,wwr,remotive,himalayas,watchlist,linkedin")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
  /**
   * LinkedIn job alerts, read from your own mailbox. Either or both.
   * A folder of saved .eml files needs no credentials at all.
   */
  LINKEDIN_ALERTS_DIR: blankAsUndefined,
  LINKEDIN_IMAP_HOST: blankAsUndefined,
  LINKEDIN_IMAP_PORT: z.coerce.number().int().positive().default(993),
  LINKEDIN_IMAP_USER: blankAsUndefined,
  LINKEDIN_IMAP_PASSWORD: blankAsUndefined,
  LINKEDIN_IMAP_MAILBOX: z.string().default("INBOX"),
  ADZUNA_APP_ID: blankAsUndefined,
  ADZUNA_APP_KEY: blankAsUndefined,
  /** Sent to every job board. Identifies this tool and where to complain. */
  JOB_SOURCE_USER_AGENT: z
    .string()
    .default("JobHunterAI/0.1 (personal job search; +http://localhost:3100)"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

export type Env = z.infer<typeof EnvSchema>;

function loadEnv(): Env {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const env = parsed.data;

  // A misconfiguration that would otherwise surface as a confusing 401 at the
  // first LLM call, halfway through a search run.
  if (env.AI_PROVIDER === "anthropic" && !env.ANTHROPIC_API_KEY) {
    throw new Error(
      'AI_PROVIDER is "anthropic" but ANTHROPIC_API_KEY is not set. ' +
        'Set the key, or use AI_PROVIDER="claude-cli" for local development.',
    );
  }
  return env;
}

export const env = loadEnv();
