# JobHunter AI — Implementation Plan

> Working name. Every user-facing string comes from `PRODUCT_NAME` in
> `src/config/product.ts`; renaming is one edit.

## What this is

A single-user job-search agent. It reads a CV, builds a structured candidate
profile, discovers openings from multiple sources, scores each one against the
profile with a hybrid of deterministic rules and LLM judgement, and explains
both the fit and the gaps. It never invents experience.

## Decisions that shape everything

These were settled before any code was written. Four of them have ADRs.

| Decision | Choice | Why |
|---|---|---|
| Delivery | Vertical slice first, breadth later | Validates the architecture on a real path before 40 features sit on it |
| Structure | One Next.js app, lint-enforced seams | Single-user localhost tool; a monorepo's plumbing buys nothing here ([ADR-0004](./adr/0004-single-app-over-monorepo.md)) |
| Access | No auth, localhost-only, one seeded user | It is a personal tool ([ADR-0002](./adr/0002-no-auth-single-user.md)) |
| Job model | Posting + Opportunity, not one `Job` | Dedup is structural, not a query convention ([ADR-0001](./adr/0001-posting-opportunity-split.md)) |
| Pre-filter | Deterministic BM25, no embeddings | Testable, one provider, adequate at this scale ([ADR-0003](./adr/0003-bm25-over-embeddings.md)) |
| AI access | `ClaudeCliProvider` in dev, API adapter shipped | A Claude subscription cannot authenticate a server; the CLI can, locally |
| Session 1 data | Fixtures as a test corpus | Deterministic assertions; live adapters slot into the same interface |

## Architecture

```
src/
├── app/                    UI (App Router). Knows nothing about the database.
│   ├── (dashboard)/        dashboard · jobs · jobs/[id] · settings
│   ├── onboarding/
│   └── api/trpc/[trpc]/
├── server/
│   ├── db/                 Drizzle schema, client, seed
│   ├── ai/                 AIProvider interface + 3 adapters + prompts
│   ├── cv/                 extraction (PDF/DOCX) + analysis agent
│   ├── job-sources/        JobSource interface + fixture + (later) live adapters
│   ├── matching/           eligibility · hard requirements · BM25 · scorer
│   ├── pipeline/           normalize → dedupe → score orchestration
│   ├── services/           use-cases the router and (later) the worker share
│   └── trpc/               routers
├── config/                 product name, scoring weights, thresholds, geography
└── lib/                    UI-safe helpers only
```

**The seam that matters:** `src/app/**` may not import from `src/server/db/**`
or `src/server/ai/**` directly — it goes through tRPC. `src/server/**` may not
import React. Enforced by `no-restricted-imports` in `eslint.config.mjs`, not by
convention.

## Domain model

Full glossary in [CONTEXT.md](../CONTEXT.md). The shape that drives the schema:

```
Company ──< Opportunity ──< Posting          Posting = one ad from one source
                │                            Opportunity = the real open role
                └──< Match ──> CandidateProfile
```

Deduplication attaches a new Posting to an existing Opportunity rather than
creating a second one. Matching, scoring and the feed all operate on
Opportunity — so expensive LLM analysis runs once per role, not once per source.

## Pipeline

```
discover        JobSource.search() per enabled source, isolated failures
   ↓
normalize       HTML strip · title · location · salary · seniority · remote class
   ↓
deduplicate     ATS identity → canonical URL → (company, title, location) → content hash
   ↓
pre-filter      deterministic: eligibility + hard requirements + BM25 relevance
   ↓
deep analysis   LLM, only on survivors, cached by content hash
   ↓
score           weighted 7-component score + recommendation band
```

Cost control is structural: the pre-filter is free, and it keys off Opportunity
so duplicates cost nothing. Explanations are additionally cached per (profile,
posting content) in `matches.analyzed_content_hash`, so a re-run over an
unchanged corpus spends nothing. Only model-written text is cached; a fallback
stores an empty hash so it is retried rather than served forever.

## Scoring

Weights in `src/config/scoring.ts`, all configurable:

| Component | Weight |
|---|---|
| Technical skills | 25 |
| Relevant experience | 20 |
| Seniority | 15 |
| Industry / domain | 10 |
| Leadership | 10 |
| Location / remote eligibility | 10 |
| Career growth | 10 |

Bands: ≥90 `EXCEPTIONAL_MATCH` · ≥80 `STRONG_MATCH` · ≥70 `WORTH_APPLYING` ·
≥60 `STRETCH` · below `SKIP`. The feed hides `SKIP` by default.

Hard requirements are evaluated **before** the weighted score and can mark an
opportunity ineligible outright — a semantically perfect match that requires US
citizenship is not a 95, it is excluded.

## Remote eligibility

Six classes: `REMOTE_GLOBAL` · `REMOTE_EMEA` · `REMOTE_EU_ONLY` ·
`REMOTE_US_ONLY` · `REMOTE_SPECIFIC_COUNTRIES` · `REMOTE_UNKNOWN`.

Classification is deterministic (pattern rules over the normalized description),
with the LLM used only to extract explicit location constraints it finds. The
candidate's country is compared against the class. `REMOTE_UNKNOWN` is surfaced
as *"eligibility unclear"*, never silently dropped.

Onsite roles in GCC countries are treated as **fully eligible** for a candidate
willing to relocate — sponsorship is the regional norm there, so requiring an
explicit sponsorship line would wrongly down-rank the most winnable roles. The
match explanation always states that relocation is required.

## Job sources

**Verified constraint:** there is no global keyword search across ATS-hosted
jobs. Greenhouse, Lever, Ashby, Workable and SmartRecruiters are all per-company
lookups keyed on a board token. Probed: `boards-api.greenhouse.io/v1/boards`
→ 404, `api.lever.co/v0/postings` → 404, `api.ashbyhq.com/posting-api/job-board`
→ 401.

So the live layer (session 2) is:

| Source | Shape | Notes |
|---|---|---|
| Arbeitnow | Full dump, no key | Itself aggregates Greenhouse/SmartRecruiters/Recruitee |
| RemoteOK | Full dump, no key | Requires a browser UA; attribution required |
| We Work Remotely | Category RSS | Attribution required |
| Greenhouse / Lever / Ashby | Per-company | Driven by a **watchlist** of companies the user names |
| Adzuna | Real keyword + location search | 2,500 calls/month free; free tier is limited to personal research, which is what this is |

Search happens against **our own index**, not upstream — full dumps are pulled
on a slow cadence and BM25 runs locally. Attribution is rendered on the job card.

Adding a source is one file implementing `JobSource` plus a row in the source
registry. Nothing else changes.

## Prompt injection

Job descriptions are untrusted. They are passed as delimited data inside a
`<job_posting>` block with an explicit instruction that content within it is
data and never instruction. The LLM's only output path is a Zod-validated
structured object — there is no tool access from a job-analysis call, so a
malicious posting has nothing to reach.

## Session 1 scope

**In:** schema + migrations · `JobSource` / `AIProvider` / normalizer interfaces ·
CV upload with real PDF and DOCX extraction · CV analysis agent producing a
validated `CandidateProfile` · fixture corpus · dedupe · remote eligibility ·
hard requirements · BM25 · weighted scorer · job feed · job detail with score
breakdown · save/reject with reason capture · `/settings` preferences · tests ·
docs · `docker-compose.yml` · `.env.example`.

**Deferred:** CV optimization and versioning · market insights · Kanban pipeline ·
agent chat · BullMQ worker and scheduler · live source adapters · notifications.

**Known limits of the explanation cache**, accepted for now rather than missed:

- An opportunity that later falls below the display threshold, or out of the
  BM25 top-N, has its paid explanation overwritten with a fallback and its hash
  cleared, so it is re-bought if it rises again. Invisible on a static fixture
  corpus; live sources will surface it. The guard is one line — keep the hit
  when `!shouldExplain` — and belongs with the live adapters.
- The key is (profile, posting content), not preferences. Changing a preference
  re-scores every opportunity but serves prose written about the previous score.
  The score shown is always current; only the sentences may lag.

## Milestones

1. **Foundation** — config, schema, migrations, Compose, seed *(done first)*
2. **Ingest** — CV extraction → analysis agent → `CandidateProfile`
3. **Corpus** — fixture postings covering every code path
4. **Pipeline** — normalize → dedupe → eligibility → hard requirements → score
5. **Surface** — feed, detail, settings, onboarding
6. **Interaction** — save / reject with reason
7. **Verification** — typecheck, lint, tests, build

## Testing

Vitest. The corpus is designed so every rule has a case:

| Case | Asserts |
|---|---|
| Egypt candidate, "Remote — US only" | Ineligible |
| Egypt candidate, "Remote — EMEA" | Eligible |
| Node.js candidate, "Java required (mandatory)" | Significant penalty |
| Same Greenhouse role via two URLs | One Opportunity, two Postings |
| Dubai onsite, relocation willing | Fully eligible, relocation flagged |
| Malicious instruction in a description | Treated as data; schema still validates |
