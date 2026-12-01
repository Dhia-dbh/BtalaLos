# CLAUDE.md

Last analyzed: 2026-11-21, commit bc783f4 (plus portal-tracking changes)

Also follow `AGENTS.md` (project rules: concise output, no fallback logic, no invented paths/endpoints, ask when inputs are missing, modify only requested files).

If you change architecture, commands, or module responsibilities, update the relevant docs/ai file in the same change.

## Project

Btalalos: self-hosted, single-user job application manager. Fork of Dossier 1.9.2 (AGPL-3.0-only). Fork additions: host Codex and Claude Code bridges, LaTeX project preparation in Git worktrees, ordered PDF packages, preparation history, browser automation (portals, Gmail), recruiter follow-up, multi-source search.

Stack: Next.js 16.3.6 (App Router, standalone output), React 19.3, TypeScript 5, Prisma 7.10 (`@prisma/adapter-pg`), PostgreSQL 18, Node 24, Yarn 4.18, zod 4, Tailwind 4, Vitest 5, Playwright 1.63. Host services: plain Node ESM in `scripts/`, Python PyMuPDF for PDF merging.

## Commands

App commands run in the `app` container via `docker/bin/yarn` (dependencies live in a container volume).

```bash
docker compose up -d                      # db + app (http://localhost:3000); app runs prisma generate, migrate deploy, seed, next dev
docker/bin/yarn lint
docker/bin/yarn typecheck                 # next typegen && tsc --noEmit
docker/bin/yarn test                      # vitest: node, db, dom projects
docker/bin/yarn vitest run <file>
docker/bin/yarn test:coverage             # fails below thresholds in vitest.config.mts
docker/bin/yarn test:application-worker   # also: test:application-host, test:browser, test:codex-bridge, test:claude-bridge, test:worker-container
docker/bin/yarn build && docker/bin/yarn test:e2e
docker/bin/yarn prisma migrate dev --name <name> && docker compose restart app
docker/bin/yarn prisma db seed -- --demo [--reset]
docker/bin/yarn hash-password             # value for DOSSIER_PASSWORD
docker compose up -d studio               # Prisma Studio on 127.0.0.1:5555
```

Verification on 2026-11-21, dev container, working tree:
- Pass: `typecheck`, `test:application-host`, `test:browser`, `test:codex-bridge`, `test:worker-container`.
- `lint` fails only on the git-ignored `data/profile-reconciliation-20261104/apply.ts` (see Gotchas).
- `test`: 1866 passed, 2 failed, 43 skipped. Failures: `src/lib/jobs/score-posting.db.test.ts` and `src/app/(app)/jobs/actions.db.test.ts` (stale expectations; fixed on 2026-11-29); `src/lib/preparation/service.db.test.ts` cannot load without `git`.
- `test:application-worker` and `src/lib/preparation/service.db.test.ts` need `git`, `latexmk`, Poppler and PyMuPDF. The dev `app` image does not include them, but CI installs them.
- Not run: `build`, `test:e2e`, `test:coverage`.

Verification on 2026-11-29 (company follow-up, working tree): `typecheck` and `test` pass (1990 passed, 31 skipped), `test:application-worker` passes on the host, `build` passes, and `e2e/accessibility.spec.ts` passes (79). `git`, `latexmk`, `texlive-latex-recommended`, Poppler and PyMuPDF were installed in the running `app` container by hand (lost when it's recreated), so the preparation `*.db.test.ts` ran.

Verification on 2026-11-30 (branch `ui-overhaul`, Airmail UI): `typecheck` passes; `test` passes (2012 passed, 31 skipped) when run alone (two concurrent runs collide on the `_test` DB); `lint` fails only on the git-ignored `data/` file. axe (WCAG 2.2 AA, serious/critical) on Dashboard, Applications, Find jobs, Inbox, Settings, Startups, Agent, Profile and Track in both schemes: clean except one target-size note on Find jobs' Show more (layout shift from `content-visibility`). Every main screen fits 375px. Not run: `build`, `test:e2e`.

Verification at the end of the overhaul (2026-11-30, branch `ui-overhaul`): `typecheck` passes; `test` passes (2015 passed, 31 skipped) when run alone; `lint` fails only on the git-ignored `data/` file (plus one existing unused-variable warning in `library.tsx`). axe (WCAG 2.2 AA, serious/critical) is clean on 15 screens in both schemes, and none scrolls sideways at 375px. e2e specs were updated to the new button names (no glyphs: "Read the posting", "Create application", "Read my resume") but not run. Not run: `build`, `test:e2e`.

## Directory map

- `src/app/(app)/` — signed-in screens: dashboard, applications, new (+ `new/latex`), track (no-document applications), jobs, agent, startups, inbox, profile, resume, settings, preparation, automation.
- `src/app/api/` — route handlers: preparation, browser, recruiter, jobs (SSE), pdf, export/import, downloads, artifacts, google, mcp, oauth, health.
- `src/app/print/`, `src/app/login/`, `src/app/oauth/`, `src/app/dev/` — PDF print pages, sign-in, connector consent, dev pages.
- `src/components/` — `ui/` primitives (radix), `documents/`, `preparation/`, `browser/`, `email/`, toast.
- `src/lib/ai/` — providers, AI tasks, fact guard.
- `src/lib/jobs/` — background job runner and job types.
- `src/lib/preparation/` — LaTeX/native preparation runs, worker client, artifacts, exports.
- `src/lib/browser/` — browser runs (portals, Gmail, outreach).
- `src/lib/job-search/` — job source adapters, multi-source search.
- `src/lib/agent/`, `src/lib/startups/`, `src/lib/google/`, `src/lib/connector/`, `src/lib/auth/`, `src/lib/pdf/` — job agent, startups, Gmail/Calendar, Claude MCP connector, sign-in, PDF rendering.
- `src/lib/*.ts` — domain modules (applications, status, settings, data export/import, backups, secrets, env, action/route helpers).
- `src/generated/prisma/` — generated Prisma client (git-ignored).
- `src/hooks/`, `src/test/` — client hooks; test helpers (`db.ts`, fixtures, DOM setup).
- `prisma/` — schema, 45 migrations, seed.
- `scripts/` — application worker (8788), host companion (8789), Codex bridge (8787), Claude bridge (8790), browser runtime, systemd units, `hash-password.ts`.
- `e2e/` — Playwright specs and fake AI/jobs/Google servers.
- `docker/` — `bin/yarn`, `start.sh`, `worker.Dockerfile`, studio proxy.
- `docs/` — user docs; `docs/ai/` — agent docs (below); `docs/research/` — search research.
- `extension/tracker/` — application-tracker browser extension (Chromium and Firefox); installed by `scripts/tracker/install.mjs`.
- `site/` — static project website. `data/` — local data dir in dev (git-ignored).
- Compose files: `compose.yml` (dev), `compose.production.yml`, `compose.preparation.yml` (+ `.host.yml` for native Docker Engine).

## Conventions

- Server config through `env` from `src/lib/env.ts`, not `process.env`. DB through `prisma` from `src/lib/prisma.ts`.
- Mutations: `action(zodSchema, handler)` (`src/lib/action.ts`) in `"use server"` `actions.ts`; `ActionError` for user-visible errors. Route handlers wrapped in `route()` (`src/lib/route.ts`).
- Server modules start with `import "server-only"`.
- Long AI work = background job: `defineJob` + import in `src/lib/jobs/definitions.ts`; jobs must be idempotent.
- Naming: "job" = background task; a job advert is a "posting".
- Change application status only via `setStatus` (`src/lib/status-actions.ts`) or `changeStatus()`.
- `Setting` and `ProfileField` are key-value tables; typed in `src/lib/settings.ts` / `src/lib/profile.ts`; no migration for new keys.
- JSON columns validated with zod (`src/lib/application-data.ts`, `src/lib/preparation/types.ts`).
- Secrets encrypted with `src/lib/secrets.ts` per purpose key.
- Tests next to code: `*.test.ts` (node), `*.db.test.ts` (real Postgres, `_test` DB, `resetDatabase()`), `*.test.tsx` (jsdom). Host scripts: `node --test`.
- Comments explain why, often citing issue/epic ids (`E6-7`, `#221`).
- User-facing strings: short, plain sentences.
- UI rules (binding, from `PRODUCT.md`): a posting's score sits in the card's top-right corner (ring when scored, `IconButton` when not); repeated per-item actions are `IconButton`s (`src/components/ui/icon-button.tsx`) with a tooltip and accessible name; items hidden by a filter or dismissal show as one line, "16 hidden · Show"; statistics are compact numbers, with explanations in a tooltip. Page side gutters use `px-page`/`mx-page`, never fixed `px-10`.

## Gotchas

- Single instance only: job queue and all schedules (backups, inbox, agent, startups, job sweep) are in-process timers (`src/instrumentation.ts`).
- App restart fails every active `PreparationRun` (`recoverPreparations`) and interrupted jobs; retry is manual.
- `src/lib/preparation/worker.ts` reads `process.env.DOSSIER_WORKER_URL/TOKEN` directly. A LaTeX preparation starts from the base branch of the application's kind (`Application.baseRule` → setting `followupTemplates`), not `master`; read-only context files come from that commit, not the checked-out files.
- `yarn lint` scans git-ignored `data/`; local files there (e.g. `data/profile-reconciliation-20261104/apply.ts`) cause errors. `eslint.config.mjs` does not ignore `data/**`.
- CI (`.github/workflows/ci.yml`) triggers pushes on `main`, but the default branch is `master`: only pull requests are checked.
- `DEVELOPMENT.md` says imports are capped at 10 MB; code has `IMPORT_MAX_BYTES` 200 MB and `proxyClientMaxBodySize` "280mb".
- `.env` must not contain `$` in values (Next.js and Compose expand it); password hash format avoids `$`.
- Rotating `DOSSIER_SECRET` signs out and makes saved API keys unreadable.
- After `prisma migrate dev`, restart `app` to regenerate the client.
- Worker and host tokens must be ≥32 chars; host services bind to loopback and must not be exposed.
- Claude Code preparation adapter is fixture-tested only; only Codex was tested live.
- Shared Chrome (`scripts/browser/chrome.mjs`, profile `~/.local/share/btalalos/chrome-apply`, CDP 9333) needs Google Chrome installed and `DOSSIER_BROWSER_BIN`; `btalalos-browser` starts it, the `playwright` MCP only attaches. Autofill sign-in (`login` command) is not yet verified against real Chrome.
- Exports omit `SECRET_SETTINGS` and `INSTALL_SETTINGS` (`src/lib/data-export.ts`).
- `DOSSIER_*` names and `dossier-*` service files are retained from upstream for compatibility.

## Detailed docs

- `docs/ai/architecture.md` — components, ports, startup, data flows, module boundaries. Read first for cross-module work.
- `docs/ai/workflows.md` — adding features/jobs/AI tasks/worker ops, tests, debugging, release.
- `docs/ai/modules/preparation.md` — preparation runs, worker client, artifacts, exports.
- `docs/ai/modules/application-worker.md` — `scripts/` worker, host companion, Codex and Claude bridges, browser runtime.
- `docs/ai/modules/jobs.md` — background job runner and registered job types.
- `docs/ai/modules/ai.md` — AI providers, tasks, prompts, fact guard.
- `docs/ai/modules/job-search.md` — job sources, saved searches, research agent discovery, web discovery.
- `docs/ai/modules/company-research.md` — company research and contacts after sending, contact icons, retention sweeps.
- `docs/ai/modules/agent.md` — daily job agent.
- `docs/ai/modules/browser.md` — browser runs and portal safety rules.
- `docs/ai/modules/google.md` — Gmail and Calendar API integration.
- `docs/ai/modules/connector.md` — Claude MCP connector and its OAuth server.
- `docs/ai/modules/startups.md` — Startups screen sources and scoring.
- `docs/ai/modules/auth-security.md` — sign-in, sessions, CSP, throttling, secrets.
- `docs/ai/modules/data.md` — Prisma models, settings, export/import, backups.
- `docs/ai/modules/ui.md` — routes, components, UI conventions.
- `docs/ai/skills.md` — design and UX skills in `.claude/skills/` (sources, pins, when to use each).
- `PRODUCT.md` and `DESIGN.md` — product brief and the Airmail visual system (tokens, named rules, components); `.impeccable/surfaces/` holds per-screen direction contracts. `docs/ui-audit.md` — UI audit and Vercel review findings.
- Human docs: `DEVELOPMENT.md`, `docs/application-preparation.md`, `docs/container-worker.md`, `docs/installation.md`, `docs/browser-automation.md`, `docs/codex-cli.md`, `docs/claude-cli.md`, `docs/application-tracker.md`.
