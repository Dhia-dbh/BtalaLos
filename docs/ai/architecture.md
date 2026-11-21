# Architecture

Last analyzed: 2026-11-21, commit 5b5658e (plus uncommitted working-tree changes)

## Components

| Component | Code | Runs on | Port | Auth |
| --- | --- | --- | --- | --- |
| Next.js app (UI, actions, route handlers, background jobs, timers) | `src/` | Docker (`compose.yml` `app`, dev stage of `Dockerfile`) | 3000 | Session cookie (JWE) |
| PostgreSQL 18 | `prisma/schema.prisma` | Docker (`db`) | 5432 | Password |
| Prisma Studio (optional, profile `tools`) | `docker/studio-proxy.mjs` | Docker | 127.0.0.1:5555 | None |
| Ollama (optional, profile `ai`) | — | Docker | 11434 (internal) | None |
| Application worker | `scripts/application-worker.mjs`, `scripts/application-worker/*` | Docker (`compose.preparation.yml`, `docker/worker.Dockerfile`) or host | 8788 | `Bearer DOSSIER_WORKER_TOKEN` (≥32 chars) |
| Host companion | `scripts/application-host.mjs` | Host, loopback only | 8789 | `Bearer DOSSIER_HOST_TOKEN` (≥32 chars) |
| Codex HTTP bridge | `scripts/codex-bridge.mjs` | Host | 8787 | `DOSSIER_CODEX_BRIDGE_TOKEN` (≥32 chars) |
| Browser runtime (Playwright, Chrome/Firefox) | `scripts/browser/*` | Inside host companion or all-host worker | — | via the above |

Systemd unit files for host services: `scripts/btalalos-application-host.service`, `scripts/dossier-application-worker.service`, `scripts/dossier-codex-bridge.service`.

## Request path inside the app

1. `src/proxy.ts` (Next.js 16 "proxy", formerly middleware): optimistic session check (no DB), CSP nonce via `src/lib/csp.ts`. Lets `/login`, connector paths (`/api/mcp`, `/api/oauth/*`, `/.well-known/oauth-*`), and `/print/*` with a print token through. Signed-out `/api/*` → 401 JSON; pages → redirect to `/login?next=`.
2. Pages/layouts call `verifySession()` (`src/lib/auth/session.ts`).
3. Mutations: Server Actions via `action(schema, handler)` (`src/lib/action.ts`) or route handlers via `route()` (`src/lib/route.ts`, same-origin check, `Cache-Control: private, no-store`).
4. Data: `prisma` proxy (`src/lib/prisma.ts`, client generated to `src/generated/prisma`, `PrismaPg` adapter).

## Startup sequence (`src/instrumentation.ts`, nodejs runtime only)

`checkEnvOnStartup()` → `recoverInterruptedJobs()` → `recoverPreparations()` (fails every active `PreparationRun`) → `recoverBrowserRuns()` → timers: `startJobSweep()`, `startBackupSchedule()` (03:00), `startInboxSchedule()` (Gmail), `startAgentSchedule()` (15-min tick), `startStartupsSchedule()` → Arbeitsagentur and usage-ping notices.
All timers and the job queue are in-process: the app must run as a single instance.

## Main data flows

### Native application (New application, `/new`)
`src/app/(app)/new/actions.ts` `startReadingPosting` → job `read-posting` (`src/lib/jobs/read-posting.ts`, AI task `extractPosting` + `matchRequirements`) → `startWritingDocuments` → job `write-documents` (`tailorResume`, `writeCoverLetter`, fact guard) → `createApplication` → `createApplicationFromDocuments()` (`src/lib/application-create.ts`). Progress is streamed from `/api/jobs/[id]/events` and read by `src/hooks/use-job.ts`.

### LaTeX / package preparation (`/new/latex`, application detail)
`/api/preparation/[action]` (`prepare` | `bundle` | `compose` | `retry` | `cancel` …) → `queuePreparation()` (`src/lib/preparation/service.ts`) builds a snapshot, calls worker `inspect`, creates a `PreparationRun` (unique `activeKey` = applicationId), starts job `prepare-application` → `runPreparation()` runs named steps, each a `workerOperation()` call (`src/lib/preparation/worker.ts`) to the worker: `generate` (CLI via host companion), `worktree`, `apply`, `compile`, `commit`, `pdf`, `merge`, `export`. Outputs are stored as `ApplicationArtifact` rows plus files in `DOSSIER_DATA_DIR/preparation` (`src/lib/preparation/storage.ts`).

### Browser runs (portal applications, Gmail, outreach)
`/api/browser/[action]` → `src/lib/browser/service.ts` creates a `BrowserRun` and starts job `browser` → `hostBrowser(command)` = `workerOperation("browser…", {kind:"browser"})` → worker forwards to host companion → `scripts/browser/runtime.mjs` / `gmail.mjs`. Final submissions need a review hash approval (`approveBrowserRun`) unless mode is `automatic`.

### Job search, agent, startups
- Find jobs: `src/app/(app)/jobs/actions.ts` → `runSearch()` (`src/lib/posting-searches.ts`) → `askSource()` (`src/lib/job-search/find.ts`) → `searchAcross()` (`multi.ts`) → adapters via `searchPostings()` (`index.ts`, 30-min in-memory cache).
- Job agent: `src/lib/agent/schedule.ts` → job `agent-scan` → `score-posting` → `AgentCandidate` → job `agent-draft`.
- Startups: `src/lib/startups/refresh.ts` (Hacker News sources, robots.txt aware).

### External services called by the app
AI providers (Ollama/llama.cpp, LM Studio, OpenAI-compatible incl. Codex bridge, Anthropic, Mistral); job sources (JSearch, Adzuna, Freehire, Arbeitsagentur); Brave Search (`src/lib/web-search.ts`); Google OAuth/Gmail/Calendar (`src/lib/google`); GitHub releases (`src/lib/update-check.ts`); usage ping (`src/lib/usage-ping.ts`, opt-in, production only).

## Module boundaries

- `src/app/**` holds screens, Server Actions and route handlers. Business logic lives in `src/lib/**`.
- Server-only modules start with `import "server-only"` (aliased to an empty module in Vitest).
- Every background job type must be registered by import in `src/lib/jobs/definitions.ts`.
- The app never runs Git, LaTeX, Poppler or CLIs itself; it delegates to the worker through `workerOperation()`.
- The worker never touches the database; it returns results, the app persists them.
- Host companion only accepts kinds `capabilities`, `generate`, `reveal`, `browser`.
