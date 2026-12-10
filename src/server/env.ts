import { z } from "zod";

import { isOpenCodeModelSpec } from "./ai/model-spec";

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
  AI_PROVIDER: z
    .enum(["claude-cli", "anthropic", "fixture", "opencode-cli"])
    .default("claude-cli"),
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
      (v ??
        "arbeitnow,remoteok,wwr,remotive,himalayas,workingnomads,watchlist,linkedin")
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

/**
 * Pure so the startup rules can be tested against a plain object, without
 * mutating process.env or re-importing the module for its side effect.
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const parsed = EnvSchema.safeParse(source);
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

  // The OpenCode CLI takes one `-m provider/model#variant` string, not a bare
  // model name. Catch it here rather than at the first call, where it would
  // surface as a non-zero exit halfway through a run.
  if (env.AI_PROVIDER === "opencode-cli" && !isOpenCodeModelSpec(env.AI_MODEL)) {
    throw new Error(
      `AI_PROVIDER is "opencode-cli" but AI_MODEL is ${JSON.stringify(env.AI_MODEL)}, ` +
        'which is not an OpenCode model spec. Set AI_MODEL to "provider/model" with an ' +
        'optional "#variant" suffix, containing no whitespace or quotes — for example ' +
        '"opencode-go/deepseek-v4.1-flash".',
    );
  }
  return env;
}

export const env = parseEnv(process.env);
