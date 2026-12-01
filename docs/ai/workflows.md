# Workflows

Last analyzed: 2026-11-21, commit bc783f4 (plus portal-tracking changes)

All app commands run inside the `app` container through `docker/bin/yarn` (uses the running container, else a one-off one). Host-service scripts (`scripts/*.mjs`) can also run with host Node ≥22.

## Add a feature (typical order)

1. Schema: edit `prisma/schema.prisma` → `docker/bin/yarn prisma migrate dev --name <name>` → `docker compose restart app` (regenerates the client; Prisma 7 `migrate dev` does not run `generate`). New settings or profile fields need no migration (key-value tables, map them in `src/lib/settings.ts` / `src/lib/profile.ts`).
2. Logic in `src/lib/<area>`; start server modules with `import "server-only"`; read config from `env` (`src/lib/env.ts`), DB via `prisma` (`src/lib/prisma.ts`).
3. Mutation: Server Action with `action(zodSchema, handler)` in the screen's `actions.ts`; throw `ActionError` for user-facing messages. Use `route()` only for files, uploads, streams, or bodies >1 MB.
4. Long AI work: `defineJob()` in a new file and import it in `src/lib/jobs/definitions.ts`; start with `startJob(def, input, { key, applicationId })`; follow it with `src/hooks/use-job.ts`.
5. New AI task: add to `src/lib/ai/tasks/`, export function + `*_VERSION` in `tasks/index.ts`, add a fake answer in `e2e/fake-ai.mts` if an e2e flow hits it.
6. New worker operation: add a `kind` branch in `scripts/application-worker/operations.mjs` (or `host-actions.mjs` + `allowedKinds` in `scripts/application-host.mjs`), call it with `workerOperation()`; add a `node --test` case.
7. Export coverage: new persisted data → update `src/lib/data-export.ts` / `src/lib/data-import.ts` (bump `EXPORT_SCHEMA_VERSION`).
8. Tests next to the code (see below); raise coverage thresholds in `vitest.config.mts` if coverage rises.
9. Update the relevant `docs/ai/*` file and `CLAUDE.md` if commands, architecture or responsibilities changed.

## Run tests

| What | Command | Notes |
| --- | --- | --- |
| All Vitest projects | `docker/bin/yarn test` | Projects `node` (`*.test.ts`), `db` (`*.db.test.ts`, serial, DB `dossier_test` or `TEST_DATABASE_URL`, must end in `_test`), `dom` (`*.test.tsx`, jsdom) |
| One file | `docker/bin/yarn vitest run <path>` | |
| One project | `docker/bin/yarn vitest run --project db` | unverified |
| Coverage | `docker/bin/yarn test:coverage` | Fails below thresholds (global lines 86; `src/lib/**` lines 94) |
| Lint | `docker/bin/yarn lint` | |
| Types | `docker/bin/yarn typecheck` | `next typegen && tsc --noEmit` |
| Worker/host/bridge/browser | `docker/bin/yarn test:application-worker`, `test:application-host`, `test:browser`, `test:codex-bridge`, `test:worker-container` | `test:application-worker` and `src/lib/preparation/service.db.test.ts` need `git`, `latexmk`, Poppler, PyMuPDF (`DOSSIER_PYTHON_BIN`). The dev `app` container lacks them (verified 2026-11-21: "Required executable is unavailable: git"), so run these on a host with the tools or rely on CI. |
| E2E | `docker/bin/yarn build && docker/bin/yarn test:e2e` | Port 3100, DB `dossier_e2e`, fakes on 3999 (AI), 3998 (jobs), 3997 (Google); not run in this analysis |
| Live AI | `docker compose exec -e AI_LIVE=ollama app yarn vitest run src/lib/ai/providers.live.test.ts src/lib/ai/tasks/tasks.live.test.ts` | Skipped without `AI_LIVE` |
| Live job sources | `JOBS_LIVE=jsearch|adzuna|arbeitsagentur` (see `DEVELOPMENT.md`) | Spends API quota |

DB test helper: `resetDatabase()` in `src/test/db.ts`; global setup `src/test/db-global-setup.ts`.

## Debug

- App logs: `docker compose logs -f app`. Server errors go through `logServerError()` (`src/lib/log.ts`) without the data involved.
- DB: `docker compose up -d studio` → http://localhost:5555; or `docker compose exec db psql -U postgres -d dossier`.
- Locked out: `DELETE FROM "LoginThrottle"`.
- Stuck job: on restart `recoverInterruptedJobs()` marks running jobs failed; `PreparationRun`s become `FAILED` ("Btalalos restarted…"); retry explicitly.
- Worker unreachable: check `DOSSIER_WORKER_URL`/`DOSSIER_WORKER_TOKEN` in the app container; `GET <worker>/health`.
- Generation details: `GenerationTrace` rows and the preparation overview (`src/components/preparation/overview.tsx`).
- Local model: `docker compose up -d ollama`, then `ollama pull qwen2.5:3b`; address `http://ollama:11434` in Settings.
- Demo data: `docker/bin/yarn prisma db seed -- --demo [--reset]`.

## Release

- CI (`.github/workflows/ci.yml`): on pull requests and pushes to `main` — lint, typecheck, `test:codex-bridge`, `test:application-worker`, `test:application-host`, `test:coverage` with Postgres service; separate e2e job; builds and pushes `ghcr.io/<owner>/<repo>:<sha>` on `main`.
- Release (`.github/workflows/release.yml`): push a tag `v*` → waits for the commit's image, tags it with the version and `latest`, creates a GitHub release from the tag message.
- Website: `.github/workflows/pages.yml`, `site/build.sh`.
- Version: `package.json` `version` (1.11.0); tags end at `v1.11.0`. The release workflow waits for an image CI only builds on `main`, so releases are made with `gh release create` and the workflow run is cancelled.
- Local production image: `docker build --target production -t btalalos:local .` then `docker compose -f compose.production.yml up -d`. Worker image: `docker/worker.Dockerfile` via `compose.preparation.yml`.
- `captain-definition` exists for CapRover deployment (uses `./Dockerfile`).

## Gotcha: branch names

The default branch is `master` (local and `origin/HEAD`), but `ci.yml` triggers pushes only on `main` (inherited from Dossier). So CI runs on pull requests only, and the image build/push on `main` never runs here. CI does not run `test:browser` or `test:worker-container`.
