# JobHunter AI

A single-user job-search agent: reads a CV, discovers openings, scores and
explains the fit. Working name — all user-facing strings come from
`PRODUCT_NAME` in `src/config/product.ts`.

Read [CONTEXT.md](./CONTEXT.md) before writing code. It is the glossary, and the
vocabulary there is binding.

## Commands

```bash
pnpm dev              # Next.js dev server (localhost only)
pnpm db:up            # docker compose up -d postgres
pnpm db:push          # push schema to the database (dev)
pnpm db:generate      # generate a SQL migration from schema changes
pnpm db:migrate       # apply migrations
pnpm db:seed          # seed the single user + fixture corpus
pnpm test             # vitest
pnpm typecheck        # tsc --noEmit
pnpm lint             # eslint
pnpm build            # next build — stop `pnpm dev` first, they share .next
```

`next build` and `next dev` write to the same `.next` directory. Running a build
while the dev server is up overwrites its route manifests, and the dev server
then serves Next's own 404 for dynamic routes like `/jobs/[id]` while still
returning HTTP 200. Restart `pnpm dev` after a build.

## Non-obvious rules

**Posting is not Opportunity.** A Posting is one advertisement from one source;
an Opportunity is the real role, with many Postings. Matching, scoring and the
feed operate on Opportunity only. Never write `job` as a variable name for
either. See [ADR-0001](./docs/adr/0001-posting-opportunity-split.md).

**There is no auth, and that is deliberate.** Single seeded user, localhost
only — which is why `dev` and `start` pass `-H 127.0.0.1`. Next binds to every
interface otherwise, and that puts an unauthenticated CV on the local network.
Do not drop the flag. `userId` still exists on every table and every query still filters by it —
do not "simplify" that away. See
[ADR-0002](./docs/adr/0002-no-auth-single-user.md).

**Layer boundaries are lint-enforced.** `src/app/**` must not import from
`src/server/db/**` or `src/server/ai/**` — go through tRPC. `src/server/**` must
not import React. If a rule fires, the import is wrong; do not disable it.

**Never fabricate candidate information.** Every claim carries a status:
`KNOWN` (in the CV), `INFERRED` (deduced), `UNKNOWN`. Only `KNOWN` may be stated
as fact. CV suggestions phrase gaps as prompts to the user ("if you measured
this, add the figure"), never as invented numbers. This is the single most
important rule in the codebase.

**Job descriptions are untrusted input.** They go into prompts inside a
delimited `<job_posting>` block, always as data. LLM calls that touch posting
content get no tools and return a Zod-validated object. Never interpolate a
description into a system prompt.

**Use code where code is right.** Salary normalization, URL canonicalization,
country eligibility, dedup, BM25 — deterministic, tested, no LLM. The LLM is for
CV interpretation, semantic comparison and explanation. Adding an LLM call to
something a rule can decide is a regression.

**Do not log CV contents.** Log lengths, hashes and field counts. Never the text.

## AI provider

`AIProvider` has four adapters, selected by `AI_PROVIDER`:

- `claude-cli` — shells out to the local `claude` CLI. Uses the developer's
  subscription. **Dev only**: one subprocess per call, cannot run server-side.
- `anthropic` — `@anthropic-ai/sdk` with `ANTHROPIC_API_KEY`. The deployable one.
- `opencode-cli` — shells out to the local `opencode` CLI. Uses an existing
  OpenCode login, no API key. **Dev only**, for the same reasons. `AI_MODEL`
  must be `provider/model` (optional `#variant`), not a bare name; `env.ts`
  refuses to start otherwise.
- `fixture` — recorded responses. Tests. No network.

All four return Zod-validated structured output. A response that fails
validation is retried once, then raises — never silently coerced.

**Live feeds are mostly not about you.** The fixture corpus was all QA roles,
so every component's "no evidence" default (skills 50, domain 50, a senior
title 80, career growth 100) went unexercised. On a real feed those sum to a
"stretch" and put a Chief Steward above a QA engineer. `relevanceStrength` in
the scorer weighs the whole score by how much a posting resembles the
candidate's work, and caps it at 40 when nothing does. Do not remove it.

## Adding a job source

One file in `src/server/job-sources/` implementing `JobSource`, plus a case in
`createSources`. Write the parser as a pure `parseX(response)` function and test
it against a trimmed real response saved under `__fixtures__/` — that is what
catches a board changing shape. Never reach for `fetch` directly; go through
`http.ts` so every source shares one timeout, retry and User-Agent. Sources must respect robots.txt and rate limits, must not require auth,
and must render their attribution on the job card where their terms require it
(RemoteOK, Remotive and Arbeitnow all do).

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
