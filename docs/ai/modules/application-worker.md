# Module: application worker, host companion, Codex bridge, browser runtime (`scripts/`)

Last analyzed: 2026-11-21, commit 5b5658e (plus uncommitted working-tree changes)

Plain Node ESM (`.mjs`), no TypeScript, no dependency on the Next.js app. Tested with `node --test`.

## Application worker — `scripts/application-worker.mjs`

- `createWorker(config, { executeOperation, allowedKinds, maxRequestBytes })` returns `{ server, close }`.
- HTTP: `GET /health`; `POST|GET|DELETE /operations/:key` (`[a-zA-Z0-9_-]{1,100}`). Bearer token compared against `DOSSIER_WORKER_TOKEN` (≥32 chars).
- Operation receipts persist as JSON in `<data>/receipts`, so a re-POST of the same id returns the stored result.
- Env: `DOSSIER_WORKER_TOKEN`, `DOSSIER_WORKER_REPOSITORY_ROOT`, `DOSSIER_WORKER_DATA_DIR`, `DOSSIER_WORKER_EXPORT_DIR`, `DOSSIER_WORKER_PORT` (8788), `DOSSIER_HOST_URL`/`DOSSIER_HOST_TOKEN` (container mode), `DOSSIER_PYTHON_BIN`.

## Operations — `scripts/application-worker/operations.mjs`

`execute(config, input, signal, operationId)` dispatches on `input.kind`:
`browser`, `export-files`, `capabilities`, `generate` (forwarded to host companion when `config.hostUrl` is set), `directories`, `repository`, `inspect`, `base-resume`, `worktree`, `compare-template`, `apply`, `commit`, `compile` (latexmk; lualatex uses `--safer` on host, `--nosocket` in container), `pdf`, `merge` (`merge_pdfs.py`, PyMuPDF pinned in `requirements.txt`), `export`, `reveal`.
Each operation runs in a temp dir under `<data>/operations`, removed afterwards.

Helpers: `tools.mjs` (`inside()` path containment, `atomic()`, `privateDirectory()`, `MAX_FILE` 25 MB, `MAX_PACKAGE` 200 MB), `exports.mjs`, `host-client.mjs`.

## Host companion — `scripts/application-host.mjs`

`createHost()` wraps `createWorker` with `executeHost` (`host-actions.mjs`) and `allowedKinds: capabilities, generate, reveal, browser`, 12 MB requests. Listens on `127.0.0.1:${DOSSIER_HOST_PORT||8789}`.
- `generate`: Codex (`DOSSIER_CODEX_BIN`, default `codex`) or Claude Code (`DOSSIER_CLAUDE_BIN`, default `claude`, uses `structured_output`). Returns token usage when `includeUsage`.
- `reveal`: opens an export folder (Linux `gdbus`).
- Claude Code adapter is fixture-tested only (`scripts/application-worker/fixtures/agent.mjs`); live use is unverified per README.

## Browser runtime — `scripts/browser/`

- `runtime.mjs`: `browserOperation()` with profiles `gmail` | `portals`, commands such as `start`, `observe`, `navigate`, `advance`, `expand`, gmail-*; `observe()` returns fields/controls/links; `finalControl()`, `pageHash()`, `incompleteFields()`; `closeBrowsers()`.
- `gmail.mjs`: `executeGmail()` (compose, attach, observe via the Gmail web UI).
- `network.mjs`: `isPublicIp`, `publicUrl`, `createEgressProxy()` — blocks non-public destinations.
- Env: `DOSSIER_BROWSER_ENGINE` (`chrome` default, `firefox`), `DOSSIER_BROWSER_BIN` (required for Chrome), `DOSSIER_BROWSER_DISPLAY`, `PLAYWRIGHT_BROWSERS_PATH`.

## Codex bridge — `scripts/codex-bridge.mjs`

OpenAI-compatible HTTP → `codex exec`. Env: `DOSSIER_CODEX_BRIDGE_TOKEN` (≥32, no whitespace), `DOSSIER_CODEX_BRIDGE_PORT` (8787), `DOSSIER_CODEX_MODEL` (default `gpt-6.1-sol`). Used by the app through the `OPENAI` provider. User doc: `docs/codex-cli.md`.

## Tests

`scripts/application-worker.test.mjs`, `scripts/application-host.test.mjs`, `scripts/browser.test.mjs`, `scripts/codex-bridge.test.mjs`, `scripts/worker-container.test.mjs` (checks Compose/Dockerfile config). CI installs `latexmk texlive-latex-recommended poppler-utils` and PyMuPDF for the worker tests.

## Gotchas

- Container worker is `read_only`, `cap_drop: ALL`, 2 GB memory default, `/tmp` tmpfs 512 MB; host paths must already exist (`create_host_path: false`) and be absolute.
- Native Docker Engine needs `compose.preparation.host.yml` instead of `host.docker.internal` (see `docs/installation.md`).
