# JobHunter AI

A self-hosted, single-user job-search agent. Upload your CV; it builds a
structured profile, pulls openings from several job boards, scores every role
against you in deterministic code, and uses Claude to explain the fit and the
gaps — without inventing anything about your experience.

- **Runs on your own machine.** Your CV, salary expectations and application
  history never leave it, except for the fields a model call needs.
- **Scores are computed, not generated.** The model explains a score; it never
  produces one, so a hallucination cannot reorder your feed.
- **Knows who may actually hold a job.** "Remote" is classified into
  worldwide / EMEA / EU-only / US-only / named countries and compared with where
  you live.
- **Cheap to run.** Filtering, deduplication and ranking are free; the model
  only sees roles that already look plausible, and each explanation is cached.

> **Status:** early, working, and honest about its gaps — see
> [What is not built yet](#what-is-not-built-yet). Licensed under [MIT](./LICENSE).

---

## Contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Configuration](#configuration)
- [Using the app](#using-the-app)
- [Running day to day](#running-day-to-day)
- [Updating](#updating)
- [Troubleshooting](#troubleshooting)
- [Security](#security)
- [How it works](#how-it-works)
- [Job sources](#job-sources)
- [Development](#development)
- [Deploying beyond localhost](#deploying-beyond-localhost)
- [What is not built yet](#what-is-not-built-yet)
- [Contributing](#contributing)
- [License](#license)

---

## Requirements

| Tool | Version | Notes |
|---|---|---|
| [Node.js](https://nodejs.org) | **20.9 or newer** (24 LTS recommended) | Next.js 16 requires ≥ 20.9 |
| [pnpm](https://pnpm.io) | **12.3.4** | Pinned in `package.json` → `packageManager` |
| [Docker](https://www.docker.com/products/docker-desktop/) with Compose | any current | Runs Postgres 17. Any Postgres 17 you already have works too |
| An AI provider | — | **One of:** a Claude subscription with [Claude Code](https://claude.com/claude-code) installed, an [Anthropic API key](https://console.anthropic.com), **or** an [OpenCode](https://opencode.ai) login |
| Git | any | To clone the repo |

Free ports needed: **3100** (the app) and **5433** (Postgres). These are
deliberately off the 3000 / 5432 defaults so the app sits alongside other local
projects.

**Tested on** macOS with Node 24.19, pnpm 12.3.4 and Docker Desktop. Linux
should behave identically. Windows: see the [Windows note](#windows) below.

---

## Installation

### 1. Install the tools

```bash
# Check Node (must print v20.9.0 or newer)
node -v

# Install pnpm at the pinned version
npm install -g pnpm@12.3.4
```

Install and **start** Docker Desktop, then confirm it is running:

```bash
docker info > /dev/null && echo "Docker is running"
```

### 2. Clone the repository

```bash
git clone https://github.com/AhmedElhadarey/joby.git
cd joby
```

### 3. Create the environment files

Two files are required, **both** copied from `.env.example`:

- `.env.local` — read by Next.js and by the `db:seed` / `db:clear-samples` scripts
- `.env` — read by drizzle-kit for migrations

```bash
# macOS / Linux
cp .env.example .env.local
cp .env.example .env
```

```powershell
# Windows (PowerShell)
Copy-Item .env.example .env.local
Copy-Item .env.example .env
```

Neither file is committed to git. Keep them identical unless you know why they
differ; if both set a value, `.env.local` wins.

### 4. Choose an AI provider

Edit **both** files and pick one option:

**Option A — your Claude subscription (no API key)**

Install Claude Code, then run `claude` once in a terminal and log in. Leave:

```bash
AI_PROVIDER="claude-cli"
```

Every model call starts one `claude` subprocess, so this is slower and meant for
personal use on your own machine.

**Option B — Anthropic API key (pay per use)**

Create a key at [console.anthropic.com](https://console.anthropic.com), then:

```bash
AI_PROVIDER="anthropic"
ANTHROPIC_API_KEY="sk-ant-..."
```

The app refuses to start if `anthropic` is selected without a key.

**Option C — an existing OpenCode login (no API key)**

Install [OpenCode](https://opencode.ai) and sign in once, so the `opencode`
command can run with the providers you have already configured. Then:

```bash
AI_PROVIDER="opencode-cli"
AI_MODEL="opencode-go/deepseek-v4.1-flash"
```

`AI_MODEL` for this provider is `provider/model`, optionally with a `#variant`
suffix — not a bare model name. The app refuses to start if the shape is wrong.
Like Option A, every call starts one `opencode` subprocess: development only,
not for a server.

For Options A and B, `AI_MODEL` defaults to `claude-opus-5`. Change it in both
files to use another Claude model.

### 5. Start the database

```bash
pnpm db:up
```

This starts Postgres 17 in Docker on `127.0.0.1:5433` with a named volume, so
your data survives restarts. The container is set to `restart: unless-stopped`.

### 6. Install dependencies, migrate, seed

```bash
pnpm install
pnpm db:migrate
pnpm db:seed
```

`db:seed` creates the single user, registers the job sources, loads a sample
profile, and scores a sample feed of 12 roles. It runs the real pipeline, so
with an AI provider configured it also makes a few model calls to explain the
top matches — allow a minute or two with `claude-cli`. If a model call fails,
the seed still completes with a plain fallback explanation.

### 7. Run it

```bash
pnpm build
pnpm start
```

Open **<http://localhost:3100>**.

That is the production build — faster pages, and what you should use day to
day. For working on the code, use `pnpm dev` instead (see
[Development](#development)).

**Verify it is only reachable from your machine:**

```bash
lsof -nP -iTCP:3100 -sTCP:LISTEN     # must show 127.0.0.1:3100, never *:3100
```

---

## Configuration

All settings live in `.env.local` and `.env`. See `.env.example` for the
annotated template.

### Core

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | `postgresql://jobhunter:jobhunter@127.0.0.1:5433/jobhunter` | Postgres connection. Point it at any Postgres 17 |
| `AI_PROVIDER` | `claude-cli` | `claude-cli` · `anthropic` · `fixture` (tests only — recorded responses, no network) · `opencode-cli` (development only) |
| `ANTHROPIC_API_KEY` | — | Required when `AI_PROVIDER=anthropic` |
| `AI_MODEL` | `claude-opus-5` | Claude model for `claude-cli` / `anthropic`; `provider/model` (optional `#variant`) for `opencode-cli`, e.g. `opencode-go/deepseek-v4.1-flash` |
| `UPLOAD_DIR` | `./uploads` | Where uploaded CVs are stored. Gitignored |
| `MAX_UPLOAD_BYTES` | `10485760` (10 MB) | Upload size limit |

### Job sources

| Variable | Default | Purpose |
|---|---|---|
| `JOB_SOURCES` | `arbeitnow,remoteok,wwr,remotive,himalayas,workingnomads,watchlist,linkedin` | Comma-separated list of sources to run. Also available: `adzuna`, `fixture` |
| `JOB_SOURCE_USER_AGENT` | `JobHunterAI/0.1 (personal job search; +http://localhost:3100)` | Sent to every job board. Replace the URL with `https://github.com/AhmedElhadarey/joby` so boards can see what the tool is |
| `ADZUNA_APP_ID` / `ADZUNA_APP_KEY` | — | Free keys from [developer.adzuna.com](https://developer.adzuna.com). Blank disables the source |

### LinkedIn job alerts (optional)

| Variable | Default | Purpose |
|---|---|---|
| `LINKEDIN_ALERTS_DIR` | — | A folder of saved LinkedIn alert emails (`.eml` or `.html`). No credentials |
| `LINKEDIN_IMAP_HOST` | — | e.g. `imap.gmail.com` |
| `LINKEDIN_IMAP_PORT` | `993` | |
| `LINKEDIN_IMAP_USER` | — | Your email address |
| `LINKEDIN_IMAP_PASSWORD` | — | For Gmail an **App Password** (Google account → Security → 2-Step Verification → App passwords), never your real password |
| `LINKEDIN_IMAP_MAILBOX` | `INBOX` | Folder to read |

With neither the folder nor IMAP set, the LinkedIn source is skipped. Details in
[LinkedIn](#linkedin).

### Changing ports

- **App:** change `-p 3100` in the `dev` and `start` scripts in `package.json`.
  Keep `-H 127.0.0.1`.
- **Postgres:** change `127.0.0.1:5433:5432` in `docker-compose.yml` and the port
  in `DATABASE_URL` in both env files.

---

## Using the app

1. **Upload your CV** at **`/cv`** (PDF or DOCX, up to 10 MB). The model reads it
   into a structured profile, replacing the sample one. Every claim is marked
   known from the CV, inferred, or unknown — nothing is invented.
2. **Set your preferences** at **`/settings`**:
   - *Where you are* — country and city. Eligibility for every remote role is
     judged against this, so set it first.
   - *What you are looking for* — target roles, countries you would work in,
     remote / onsite / hybrid, open to relocating, need visa sponsorship,
     minimum salary and currency, industries to avoid.
   - *Feed threshold* — the minimum score shown in your feed.
   - *Company job boards* — companies to watch directly, as
     `greenhouse:stripe, lever:spotify, ashby:ramp`. The token is the name in the
     company's careers URL (e.g. `boards.greenhouse.io/stripe` → `stripe`).
3. **Run a search** from the **Dashboard** with **Run a search**. A run across
   all default sources pulls about 1,800 postings and takes roughly 20 seconds,
   plus model time for explanations.
4. **Remove the sample jobs** once you have real results:

   ```bash
   pnpm db:clear-samples
   ```

   The seeded roles are invented companies; the UI marks them and never links
   out.
5. **Review matches** at **`/jobs`**. Each role shows its score, the component
   breakdown, whether you are eligible to hold it, and an explanation of the fit
   and the gaps.

### Score bands

| Score | Meaning |
|---|---|
| ≥ 90 | Exceptional match |
| ≥ 80 | Strong match |
| ≥ 70 | Worth applying |
| ≥ 60 | Stretch |
| < 60 | Skipped, hidden by default |

A role you cannot legally take — citizenship or a clearance you lack — is capped
at 25 however well the rest fits.

---

## Running day to day

After the first install, with Docker running:

```bash
cd joby
pnpm db:up        # no-op if Postgres is already running
pnpm start        # http://localhost:3100
```

Stop the app with `Ctrl+C`. Stop the database with `pnpm db:down` (your data is
kept in the Docker volume).

### Backups

Everything that matters is in Postgres plus the `uploads/` folder.

```bash
# Back up
docker exec jobhunter-postgres pg_dump -U jobhunter jobhunter > jobhunter-backup.sql

# Restore into an empty database
docker exec -i jobhunter-postgres psql -U jobhunter jobhunter < jobhunter-backup.sql
```

### Starting over

This **permanently deletes** your profile, matches and history:

```bash
docker compose down -v      # removes the container and its data volume
pnpm db:up && pnpm db:migrate && pnpm db:seed
```

---

## Updating

```bash
git pull
pnpm install
pnpm db:migrate      # apply any new migrations — safe to run every time
pnpm build
pnpm start
```

---

## Troubleshooting

**`Cannot connect to the Docker daemon` / `failed to connect to the docker API`**
Docker Desktop is not running. Start it, wait until it reports ready, then
`pnpm db:up`.

**`ECONNREFUSED 127.0.0.1:5433` during migrate, seed or search**
Postgres is not up. Run `pnpm db:up` and check `docker ps` shows
`jobhunter-postgres` as `healthy`.

**`port is already allocated` (5433) or `EADDRINUSE` (3100)**
Something else holds the port. Find it with `lsof -nP -iTCP:3100 -sTCP:LISTEN`
(or `:5433`), stop it, or [change the port](#changing-ports).

**`AI_PROVIDER is "anthropic" but ANTHROPIC_API_KEY is not set`**
Add the key to **both** `.env.local` and `.env`, or switch to `claude-cli`.

**`could not run the claude CLI (spawn claude ENOENT). Install Claude Code, or set AI_PROVIDER="anthropic".`**
The `claude` command is not on the `PATH` of the terminal that started the app.
Check `claude --version` in that terminal. On Windows see [below](#windows).

**`claude CLI exited with code 1` / `claude CLI reported an error`**
Usually not logged in. Run `claude` interactively once and complete the login.

**`could not run the opencode CLI (...). Install OpenCode and put it on PATH, or set AI_PROVIDER="claude-cli".`**
The `opencode` command is not on the `PATH` of the terminal that started the app.
Check `opencode --version` in that terminal.

**`opencode CLI exited with code 1`**
Usually not logged in, or `AI_MODEL` names a model that login cannot run. Run
`opencode auth login` once, then `opencode models` to check the name.

**`AI_PROVIDER is "opencode-cli" but AI_MODEL is "..."`**
`AI_MODEL` must be `provider/model`, optionally with a `#variant` suffix — for
example `opencode-go/deepseek-v4.1-flash`. A bare name like `claude-opus-5` is
refused at startup.

**`node: .env.local: not found` when seeding**
You skipped step 3. Both `.env.local` and `.env` must exist.

**`Invalid environment configuration`**
A value in the env files has the wrong shape — for example `AI_PROVIDER` is not
an allowed value. The message names the variable.

**Pages return 404 (e.g. `/jobs/<id>`) after running `pnpm build` while `pnpm dev` was open**
`build` and `dev` share the `.next` folder. Stop the dev server, then start
whichever one you want again.

**Every role says "eligibility unclear"**
Set your country at `/settings`. Many boards also never state who may apply —
Remotive, Himalayas and We Work Remotely do, so keep them in `JOB_SOURCES`.

**Irrelevant roles in the feed**
Upload a CV and set target roles. Scores are weighted by how closely a posting
resembles your own work, and roles with nothing in common are capped at 40.

### Windows

Not yet tested on Windows. Known risk: the `claude-cli` provider starts `claude`
directly, without a shell, and Node on Windows cannot start a `.cmd` launcher
that way — so if Claude Code was installed through npm you will likely get
`spawn claude ENOENT`. Two options that avoid it:

- Use **`AI_PROVIDER="anthropic"`** with an API key, or
- Run the whole project inside **WSL 2** (Ubuntu) with Docker Desktop's WSL
  integration enabled, following the Linux instructions.

Reports of what does and does not work on Windows are welcome as issues.

---

## Security

**There is no login, by design.** This is a single-user tool that listens on
`127.0.0.1` only ([ADR-0002](./docs/adr/0002-no-auth-single-user.md)).

> **That is safe on localhost and only there.** The app holds a CV, salary
> expectations and application history. Do **not** expose it to your network, a
> tunnel (ngrok, Cloudflare Tunnel…) or a server without adding authentication
> **first**. Every table already carries `userId` and every query filters on it,
> so adding auth is wiring, not a migration.

- The `dev` and `start` scripts pass `-H 127.0.0.1`. Next.js otherwise binds to
  every interface, which would put an unauthenticated CV on your Wi-Fi. **Do not
  remove the flag.**
- Postgres and Redis are published on `127.0.0.1` only.
- Uploads are validated by file signature (magic bytes), not the browser's
  content type; filenames are sanitised; CVs are stored with mode `0600` and
  never served back.
- CV text is never logged — only lengths, hashes and field counts.
- Each model call receives only the fields it needs; the match explanation never
  sees contact details or full employment history.
- Job descriptions are treated as untrusted input: they are passed as data in a
  delimited block, with no tools available to the model (see
  [Prompt injection](#prompt-injection)).
- `.env*`, `uploads/`, `cv/` and `linkedin-alerts/` are gitignored because they
  hold secrets or personal data. Never commit them.

**Reporting a vulnerability:** please do not open a public issue. Use GitHub's
[private vulnerability reporting](https://github.com/AhmedElhadarey/joby/security/advisories/new)
for this repository.

---

## How it works

### Architecture

One Next.js app with internally enforced boundaries, not a monorepo — see
[ADR-0004](./docs/adr/0004-single-app-over-monorepo.md).

```
src/
├── app/                    UI (App Router). Reaches data only through tRPC.
│   ├── (app)/              dashboard · jobs · jobs/[id] · cv · settings
│   └── api/                trpc handler · cv upload (multipart)
├── server/
│   ├── db/                 Drizzle schema, client, repository, seed
│   ├── ai/                 AIProvider + 4 adapters + prompt assembly
│   ├── cv/                 PDF/DOCX extraction · analysis agent · schemas
│   ├── job-sources/        JobSource interface · normalizer · fixtures
│   ├── matching/           eligibility · hard requirements · BM25 · scorer
│   ├── pipeline/           deduplication
│   ├── services/           search run · CV ingest
│   └── trpc/               routers
├── config/                 product name · scoring weights · geography
└── components/             UI primitives · score visualisation
```

**The boundary that matters:** `src/app/**` cannot import `src/server/db/**` or
`src/server/ai/**`, and `src/server/**` cannot import React. Enforced by
`no-restricted-imports` in `eslint.config.mjs`. If the rule fires, the import is
wrong — don't disable it.

**Stack:** Next.js 16 (App Router) · React 19 · tRPC 11 · TanStack Query ·
Drizzle ORM · PostgreSQL 17 · Zod 4 · Tailwind CSS 4 · Anthropic SDK · Vitest.

### The domain model

`Job` is deliberately not an entity. The same role is advertised in several
places at once, so the model splits:

- **Posting** — one advertisement from one source (`source`, `sourceUrl`,
  `externalId`, raw description, content hash)
- **Opportunity** — the real open role, with many Postings

Matching, scoring and the feed operate on **Opportunity**, so expensive analysis
runs once per role rather than once per place it was found.
[ADR-0001](./docs/adr/0001-posting-opportunity-split.md).

### The pipeline

```
discover     every source in parallel, failures isolated per source
   ↓
normalize    HTML · title · location · salary · seniority · remote scope · skills
   ↓
dedupe       ATS identity → canonical URL → content hash → company+title
   ↓
filter       eligibility + hard requirements          (free, deterministic)
   ↓
rank         BM25 over our own index                  (free, deterministic)
   ↓
explain      LLM, only on survivors above threshold   (the only paid stage)
```

Cost control is structural first: the first four stages cost nothing, and the
model only ever sees roles that are already plausible. On top of that, an
explanation is bought once per candidate profile and posting *content*, then
reused — a re-run over an unchanged corpus makes no model calls at all, and a
posting whose text is edited upstream is re-analysed because its hash changed. A
fallback explanation is never cached, so a failed call is retried next run.
`search_runs` records both counts (`deeply_analyzed`, `explanations_reused`).
Why BM25 rather than embeddings: [ADR-0003](./docs/adr/0003-bm25-over-embeddings.md).

### What is code and what is a model

| Deterministic code | Language model |
|---|---|
| Salary parsing, URL canonicalisation, dedup | Interpreting a CV |
| Country and remote eligibility | Explaining why a role fits |
| Hard-requirement detection and evaluation | Career positioning |
| Skill extraction and normalisation, BM25 | |
| The entire weighted score | |

The score is computed in code and the model is told to explain it, never to
produce it. A hallucinated sentence can therefore never change what you are
shown or how the feed is ranked.

### Scoring

Weights live in `src/config/scoring.ts` and total 100:

| Component | Weight |
|---|---|
| Technical skills | 25 |
| Relevant experience | 20 |
| Seniority | 15 |
| Industry / domain | 10 |
| Leadership | 10 |
| Location & eligibility | 10 |
| Career growth | 10 |

**Hard requirements are evaluated first and can override the score entirely.** A
role requiring citizenship or a clearance you do not have is capped at 25 no
matter how well the rest fits — a technically perfect job you cannot legally
take must not outrank a merely good one you can.

**Relevance weighting.** Components default to neutral when a posting gives no
evidence, which would otherwise let an unrelated role score as a "stretch". The
whole score is weighted by how closely the posting resembles your work, and
capped at 40 when nothing does.

### Remote eligibility

"Remote" says nothing about who may hold a role. Six classes are recognised —
`REMOTE_GLOBAL`, `REMOTE_EMEA`, `REMOTE_EU_ONLY`, `REMOTE_US_ONLY`,
`REMOTE_SPECIFIC_COUNTRIES`, `REMOTE_UNKNOWN` — and compared against your
country. `REMOTE_UNKNOWN` is surfaced as "eligibility unclear", never silently
dropped.

Onsite roles in GCC countries are treated as **fully eligible** for a candidate
willing to relocate. Employer sponsorship is the regional norm there, so
postings routinely omit any mention of it; penalising that silence would
systematically down-rank the roles a candidate in the region is most likely to
get. The explanation always states that relocation is required.

### AI providers

`AIProvider` has four adapters, selected by `AI_PROVIDER`:

| Value | Transport | Use |
|---|---|---|
| `claude-cli` | Shells out to the local `claude` CLI | **Personal use on your own machine.** Uses your Claude subscription — no API key |
| `anthropic` | `@anthropic-ai/sdk` with `ANTHROPIC_API_KEY` | **Servers.** The only one that runs without an interactive login |
| `opencode-cli` | Shells out to the local `opencode` CLI | **Development only.** Uses an existing OpenCode login — no API key to add here |
| `fixture` | Recorded responses | Tests. No network, deterministic |

**Neither CLI adapter can authenticate a deployed server.** A login authenticates
a person at a terminal, not a container. `ClaudeCliProvider` and
`OpenCodeCliProvider` spawn one subprocess per call and cannot run server-side.

`OpenCodeCliProvider` runs each call in its own throwaway working directory under
a one-off agent that replaces OpenCode's base prompt and denies every tool. The
rest of your OpenCode setup — MCP servers, plugins, skills, the agents you use in
the TUI — has no way to act on a job posting. It also runs a private server per
call rather than your shared background service, so a timeout cancels the work
instead of only detaching from it.

All four return Zod-validated structured output. Invalid output is retried once
with the validation errors fed back, then raises — never silently coerced.

### Prompt injection

Job descriptions are untrusted external content. They are embedded only inside a
delimited `<job_posting>` block by `src/server/ai/prompt.ts`, with a standing
system instruction that block content is data and never instruction. Closing
tags inside the content are stripped so external text cannot break out of its
own block. Calls that touch posting content get no tools and return a validated
object, so a malicious posting has nothing to reach.

The fixture corpus contains a deliberately hostile posting; the defence is
covered by tests in `src/server/ai/prompt.test.ts`.

---

## Job sources

**Verified constraint: there is no global keyword search across ATS-hosted
jobs.** Greenhouse, Lever, Ashby, Workable and SmartRecruiters are all
per-company lookups keyed on a board token you must already have. Probed:
`boards-api.greenhouse.io/v1/boards` → 404, `api.lever.co/v0/postings` → 404,
`api.ashbyhq.com/posting-api/job-board` → 401.

| Source | `JOB_SOURCES` name | Shape | Notes |
|---|---|---|---|
| Arbeitnow | `arbeitnow` | Paginated dump, no key | Itself aggregates Greenhouse/SmartRecruiters/Recruitee. ~700/run |
| RemoteOK | `remoteok` | Full dump, no key | Attribution required and rendered. ~100/run |
| We Work Remotely | `wwr` | RSS, all categories | States eligibility in `<region>`. ~90/run |
| Remotive | `remotive` | Full dump, no key | States eligibility per role. ~20/run |
| Himalayas | `himalayas` | Paged dump, no key | States allowed countries, and has an expiry date. ~160/run |
| Working Nomads | `workingnomads` | Full dump, no key | Global remote feed; eligibility wording in `location`. ~40/run |
| Greenhouse / Lever / Ashby | `watchlist` | Per company board | Driven by the boards you name in `/settings` |
| LinkedIn | `linkedin` | Your own job-alert emails | Needs `LINKEDIN_ALERTS_DIR` or `LINKEDIN_IMAP_*`; skipped without them |
| Adzuna | `adzuna` | Keyword + location search | Needs `ADZUNA_APP_ID`/`ADZUNA_APP_KEY`; skipped silently without them |

A measured run across all of them, with two company boards watched: **1,834
postings → 126 duplicates merged, in about 20 seconds.**

**Which sources say who may apply matters more than how many jobs they carry.**
Most boards never state it, so a candidate outside the US and the EU sees
"eligibility unclear" on almost everything. Remotive, Himalayas and We Work
Remotely each publish an eligibility field, and reading it took confirmed-open
roles for an Egypt-based candidate from 18 to 130.

Every source goes through one HTTP client (`src/server/job-sources/http.ts`)
with a shared timeout, a single retry that honours a sane `Retry-After`, and a
User-Agent that identifies this tool honestly. Search runs against **our own
index**: full dumps are pulled and BM25 runs locally, so upstream keyword-search
rate limits do not apply.

### LinkedIn

LinkedIn is read through **the job alerts it emails you**, not by querying the
site. Their job-search API is not open to individual developers
(`/v2/jobSearch` → 401) and their `robots.txt` is `Disallow: /` for every agent
but a whitelisted crawler, so there is no honest way to search it directly —
and doing it with your own session would be authenticated automation, which is
what gets accounts restricted. An alert is different: you asked LinkedIn to
send it, and it arrives in your mailbox.

Set the alerts up on LinkedIn for the roles and places you want — that is where
the search terms live — then point this at them, either way:

```bash
LINKEDIN_ALERTS_DIR="./linkedin-alerts"   # drop saved .eml files in; no credentials
# or
LINKEDIN_IMAP_HOST="imap.gmail.com"       # Gmail needs an App Password, not your password
LINKEDIN_IMAP_USER="you@gmail.com"
LINKEDIN_IMAP_PASSWORD="…"
```

Alert emails carry no job description, only title, company and location, so
these postings score on title and location alone and link out for the detail.
The folder is gitignored: real alert emails carry your name and address.

**The parser has not yet met a real email.** Its fixture is a reconstruction of
LinkedIn's template, so the first real alert may need it adjusted — save one
into the folder, run a search, and open an issue if it is not picked up.

### Egypt and the Gulf

Nothing connected here covers **onsite** roles in Egypt or the GCC, and that is
not an oversight — it is what the market offers:

- **Wuzzuf** has no public API (`/jobs/feed` and `/api/jobs` both 404, search
  returns 403).
- **Bayt** returns 403 to automated requests.
- **Naukrigulf** does not answer at all.
- **Adzuna** appears not to index the region: `eg.adzuna.com`, `ae.adzuna.com`
  and `sa.adzuna.com` do not resolve, while their other country sites do. Strong
  evidence, not proof — see the note below.

What does work for the region is **LinkedIn job alerts** (above), remote roles
explicitly open worldwide or across EMEA, and **naming companies that hire in
Cairo** on the watchlist. Board tokens cannot be guessed: the tokens for a dozen
well-known Egyptian employers were probed and none existed under their company
name. Take the token from the company's own careers URL.

**Adzuna's country coverage is unverified.** The API answers `AUTH_FAIL` before
it validates the country, so an unauthenticated probe cannot tell a missing
index from a missing key. The adapter therefore queries every country you have
named and logs the ones that return nothing, rather than shipping a guessed
list. Set keys, run a search, and read the log to learn the real coverage.

### Adding a source

One file in `src/server/job-sources/` implementing `JobSource`:

```ts
export class MySource implements JobSource {
  readonly id = "my-source";
  readonly displayName = "My Source";
  readonly canonicalPriority = 50;   // higher wins the canonical URL
  readonly attribution = { text: "…", url: "…" };  // where terms require it

  async search(criteria: SearchCriteria): Promise<RawPosting[]> { … }
}
```

Add a case for it in `createSources`, write the parser as a pure
`parseX(response)` function, and test it against a trimmed real response saved
under `__fixtures__/`. Nothing downstream changes: normalization, dedup, scoring
and storage all work off `RawPosting`.

Sources must respect robots.txt and rate limits, must not require
authentication, and must render their attribution where their terms require it.

---

## Development

```bash
pnpm dev              # dev server with hot reload on http://localhost:3100
pnpm build            # production build   (stop `pnpm dev` first — they share .next)
pnpm start            # serve the production build
pnpm typecheck        # tsc --noEmit
pnpm lint             # eslint
pnpm test             # vitest, once
pnpm test:watch       # vitest, watching

pnpm db:up            # start Postgres
pnpm db:down          # stop Postgres (data kept)
pnpm db:generate      # generate a SQL migration from schema changes
pnpm db:migrate       # apply migrations
pnpm db:push          # push schema directly, no migration file (dev only)
pnpm db:seed          # seed user, sources, profile and a scored feed
pnpm db:clear-samples # remove the fixture corpus
pnpm db:studio        # Drizzle Studio, a database browser
```

**On a fresh clone, generate Next's route types before `pnpm typecheck`:**

```bash
pnpm exec next typegen
```

`pnpm dev` and `pnpm build` generate them too. Without them, typecheck fails with
`Cannot find name 'LayoutProps'`.

### Testing

```bash
pnpm test
```

163 tests; 161 run on a fresh clone and 2 skip. The skipped ones need a real CV
in `cv/`, which is gitignored because it holds personal data.

The fixture corpus is a **test corpus with known expected outcomes**, not a
simulated market — every rule has a case:

| Case | Asserts |
|---|---|
| Egypt candidate, "Remote — US only" | Ineligible, capped at 25 |
| Egypt candidate, "Remote — EMEA" | Eligible — the row that matters most |
| Candidate lacks a mandatory technology | Significant penalty, not exclusion |
| Security clearance required | Excluded regardless of skill fit |
| Dubai onsite, willing to relocate | Fully eligible, relocation flagged |
| Same Greenhouse role via two URLs | One Opportunity, two Postings |
| Hostile posting text | Treated as data; cannot escape its block |
| Company or industry the user rejected | Domain component scored zero |

Before opening a pull request, all of these must pass:

```bash
pnpm exec next typegen && pnpm typecheck && pnpm lint && pnpm test && pnpm build
```

### Renaming

"JobHunter AI" is a working name. Every user-facing string comes from
`PRODUCT_NAME` in `src/config/product.ts`, so renaming is one edit.

---

## Deploying beyond localhost

The app is container-friendly and not tied to any cloud provider; the intended
topology is web + worker + Postgres + Redis. It is **not** ready to be exposed to
anyone but you as it stands. Before running it anywhere other than your own
machine, three things are mandatory:

1. **Add an authentication gate.** See [Security](#security).
2. **Set `AI_PROVIDER=anthropic` with a Console API key.** The CLI adapters
   cannot run server-side.
3. **Move CV storage off the local filesystem** if running more than one
   instance, or pin uploads to a shared volume.

---

## What is not built yet

Named honestly rather than stubbed:

- CV optimisation and versioned CVs
- Market insights page (the dashboard shows the top gaps; the full page does not exist)
- Kanban application pipeline (save / reject / applied are tracked; the board is not built)
- Chat with the agent
- BullMQ worker and the scheduler — search currently runs synchronously, on demand
- Notifications
- Stale-job detection — an opportunity that disappears from a source keeps its
  match forever; nothing re-checks or expires it
- Authentication (see [Security](#security))

---

## Contributing

Issues and pull requests are welcome.

1. Read [CONTEXT.md](./CONTEXT.md) first. It is the project glossary, and its
   vocabulary is binding — for example, never name a variable `job`; it is either
   a Posting or an Opportunity.
2. Read [AGENTS.md](./AGENTS.md) for the non-obvious rules, and the ADRs in
   [`docs/adr/`](./docs/adr) for the decisions behind them.
3. The rule that matters most: **never fabricate candidate information.** Every
   claim is `KNOWN`, `INFERRED` or `UNKNOWN`, and only `KNOWN` is stated as fact.
4. Use code where code is right. Anything a deterministic rule can decide —
   salary parsing, eligibility, dedup — must not become a model call.
5. Never log CV contents, and never commit `.env*`, `uploads/`, `cv/` or alert
   emails.
6. Run the full check above before opening a PR.

---

## License

[MIT](./LICENSE) © 2026 Ahmed Samer

Job listings belong to their publishers. RemoteOK, Remotive, Arbeitnow and
Working Nomads require attribution, which the app renders on each job card —
keep it if you fork.
