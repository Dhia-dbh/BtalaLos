# Module: application worker, host companion, Codex and Claude bridges, browser runtime (`scripts/`)

Last analyzed: 2026-11-21, commit bc783f4 (plus portal-tracking changes)

Plain Node ESM (`.mjs`), no TypeScript, no dependency on the Next.js app. Tested with `node --test`.

## Application worker — `scripts/application-worker.mjs`

- `createWorker(config, { executeOperation, allowedKinds, maxRequestBytes })` returns `{ server, close }`.
- Operations run in serial lanes: `browser`, `research` and `main` (everything else), so a browser step never waits behind a compile or a research call. Receipts record `kind`; DONE/FAILED `browser` receipts older than 24 h are deleted at startup and hourly (they hold page text).
- HTTP: `GET /health`; `POST|GET|DELETE /operations/:key` (`[a-zA-Z0-9_-]{1,100}`). Bearer token compared against `DOSSIER_WORKER_TOKEN` (≥32 chars).
- Operation receipts persist as JSON in `<data>/receipts`, so a re-POST of the same id returns the stored result.
- Env: `DOSSIER_WORKER_TOKEN`, `DOSSIER_WORKER_REPOSITORY_ROOT`, `DOSSIER_WORKER_DATA_DIR`, `DOSSIER_WORKER_EXPORT_DIR`, `DOSSIER_WORKER_PORT` (8788), `DOSSIER_HOST_URL`/`DOSSIER_HOST_TOKEN` (container mode), `DOSSIER_PYTHON_BIN`.

## Operations — `scripts/application-worker/operations.mjs`

`execute(config, input, signal, operationId)` dispatches on `input.kind`:
`browser`, `export-files`, `capabilities`, `generate` (forwarded to host companion when `config.hostUrl` is set), `directories`, `repository`, `inspect`, `base-resume`, `worktree`, `compare-template`, `apply`, `commit`, `compile` (latexmk; lualatex uses `--safer` on host, `--nosocket` in container), `pdf`, `merge` (`merge_pdfs.py`, PyMuPDF pinned in `requirements.txt`), `export`, `reveal`.
Each operation runs in a temp dir under `<data>/operations`, removed afterwards.

`inspect` resolves `baseRef` (`sourceCommit`) and reads editable and read-only context files from that commit with `git ls-tree`/`git show`, never the checked-out files. An application `worktree` requires `commit` to still equal `baseRef`'s commit.

Follow-up letters (company contacts): `worktree`, `apply`, `compile` and `commit` take `followup: true` to work on `<data>/worktrees/<id>-followup`, branch `dossier-<id>-followup`. That `worktree` creates the branch from `baseRef` (`sourceCommit`), or checks out the existing branch for a refinement; a worktree left by a stopped run is removed first; it returns `{branch, created, commit, files: {[letterPath]}}`. `commit` then requires `message` "Follow-up letter vN". `remove-worktree` (`followup: true` only) runs `git worktree remove --force`. Test: `application-worker.test.mjs` "writes follow-up letters on their own branch…".

Helpers: `tools.mjs` (`inside()` path containment, `atomic()`, `privateDirectory()`, `MAX_FILE` 25 MB, `MAX_PACKAGE` 200 MB), `exports.mjs`, `host-client.mjs`.

## Host companion — `scripts/application-host.mjs`

`createHost()` wraps `createWorker` with `executeHost` (`host-actions.mjs`) and `allowedKinds: capabilities, generate, research, claude-profiles, reveal, browser`, 12 MB requests. Listens on `127.0.0.1:${DOSSIER_HOST_PORT||8789}`.
- `generate`: Codex (`DOSSIER_CODEX_BIN`, default `codex`) or Claude Code (`DOSSIER_CLAUDE_BIN`, default `claude-personal`, the wrapper `scripts/claude-personal`, uses `structured_output`). Returns token usage when `includeUsage`.
- Claude profile: `capabilities`, `generate` and `research` take `claudeProfile` (Settings → AI provider → Claude profile, added by `workerOperation()` in `src/lib/preparation/worker.ts` when `provider` is `claude`) and run Claude Code with `CLAUDE_CONFIG_DIR` = `~/.claude` (`default`) or `~/.claude-<name>` (`scripts/claude-profile.mjs`). Without it, the service's own `CLAUDE_CONFIG_DIR` applies. `claude-profiles` lists those directories with `auth status` (`{profiles: [{id, signedIn, email}]}`); the worker forwards it to the host like `generate`.
- `reveal`: opens an export folder (Linux `gdbus`).
- Claude Code adapter is fixture-tested only (`scripts/application-worker/fixtures/agent.mjs`); live use is unverified per README.

## Browser runtime — `scripts/browser/`

- `runtime.mjs`: `browserOperation()` with profiles `gmail` | `portals`, commands such as `open`, `connect`, `status`, `open-tabs`, `start`, `observe`, `navigate`, `advance`, `expand`, gmail-*; `observe()` returns fields/controls/links; `finalControl()`, `pageHash()`, `incompleteFields()`; `closeBrowsers()` (only disconnects from the shared Chrome). With Chrome, `portals` is the shared Chrome: `open` = `ensureApplyChrome`, `connect` = `connectOverCDP(127.0.0.1:9333)`, state dropped on `disconnected`. `start` allows 3 portal sessions (1 for Gmail), one per site origin, and drops sessions whose page closed.
- `chrome.mjs`: the shared "apply" Chrome. `node chrome.mjs` owns Chrome and its egress proxy and exits with Chrome; it runs as the transient systemd user unit `btalalos-chrome` (`systemd-run --user`), so worker/host restarts (`KillMode=control-group`) don't kill it. Profile `trackerPaths().chromeProfile` = `~/.local/share/btalalos/chrome-apply`, CDP port 9333, `--password-store=gnome-libsecret`. Exports `applyChromeArgs`, `devtools`, `ensureApplyChrome` (reuses a Chrome on 9333 only if the process in the profile's `SingletonLock` has `--remote-debugging-port=9333`; Chrome writes no `DevToolsActivePort` for a fixed port), `openTabs` (raw CDP `Target.*`, reuses tabs by URL without hash), `trackerAllowance`. Its proxy runs with `allowLocal: true` (temporary, user's request 2026-11-30): loopback and private destinations pass on any port. Other `createEgressProxy()` users (research calls, portal runs) keep the default `false`.
- `gmail.mjs`: `executeGmail()` (compose, attach, observe via the Gmail web UI).
- `network.mjs`: `isPublicIp`, `publicUrl`, `createEgressProxy({ allow })` — blocks non-public destinations; `allow` passes exact loopback requests (only the tracker's `POST /api/tracker/submissions`).
- Env: `DOSSIER_BROWSER_ENGINE` (`chrome` default, `firefox`), `DOSSIER_BROWSER_BIN` (required for Chrome), `DOSSIER_BROWSER_DISPLAY`, `PLAYWRIGHT_BROWSERS_PATH`.
- Tracker commands (`scripts/tracker/`): `browser.mjs` (`btalalos-browser`, starts/reuses the shared Chrome; `--firefox` launches Playwright Firefox), `mcp.mjs` (`@playwright/mcp --cdp-endpoint http://127.0.0.1:9333`; never starts Chrome), `install.mjs` (`--chrome <path>` baked into `btalalos-browser`).

## Research — `host-actions.mjs` `research()`

Kind `research` (worker: own lane; host companion: allowed kind; forwarded like `generate`). Same model check as `generate`, prompt ≤200,000 chars, 600 s limit.
- Claude: `--tools WebSearch,WebFetch --allowedTools WebSearch WebFetch --disallowedTools "WebFetch(domain:linkedin.com)" … "WebFetch(domain:lnkd.in)" --permission-mode dontAsk`, empty MCP config, no settings/slash commands/session, `--append-system-prompt` (untrusted pages, no LinkedIn, cite pages), `--json-schema`. Env `HTTPS_PROXY`/`HTTP_PROXY` = a per-call egress proxy (`network.mjs`): verified live that fetches to 127.0.0.1 are refused.
- Codex: `runCodex({ tools: "web" })` → `-c web_search="live"`. Every call (generate too) turns off `LOCKED_FEATURES` (shell_tool, unified_exec, apps, plugins, browser_use*, computer_use, in_app_browser, code_mode_host, image_generation, multi_agent, memories, hooks) and sets `mcp_servers={}`. LinkedIn is refused by the prompt only; the app drops LinkedIn links.
- Fixture CLI: `fixtures/agent.mjs` answers prompts with `RESEARCH FIXTURE` with its args and `HTTPS_PROXY`.

## Codex bridge — `scripts/codex-bridge.mjs`

OpenAI-compatible HTTP → `codex exec`. Env: `DOSSIER_CODEX_BRIDGE_TOKEN` (≥32, no whitespace), `DOSSIER_CODEX_BRIDGE_PORT` (8787), `DOSSIER_CODEX_MODEL` (default `gpt-6.1-sol`). Used by the app through the `OPENAI` provider. User doc: `docs/codex-cli.md`.

## Claude bridge — `scripts/claude-bridge.mjs`

OpenAI-compatible HTTP → `claude -p --output-format json` (no tools, MCP, settings or sessions; system messages → `--system-prompt`; schema → `--json-schema`, answer from `structured_output`). Env: `DOSSIER_CLAUDE_BRIDGE_TOKEN` (≥32), `DOSSIER_CLAUDE_BRIDGE_PORT` (8790), `DOSSIER_CLAUDE_TIMEOUT_SECONDS` (300), `DOSSIER_CLAUDE_BIN` (default `claude-personal`). Header `x-claude-profile` (sent by `OpenAICompatibleProvider` from the `claudeProfile` setting) sets `CLAUDE_CONFIG_DIR` per request; an invalid one is `claude_profile` (400). Static catalog `fable|opus|sonnet|haiku`, `owned_by: "claude-code"`, efforts low/medium/high. Error codes `claude_*`, mapped in `src/lib/ai/errors.ts`. User doc: `docs/claude-cli.md`.

Both bridges share the HTTP server, request validation and process-group handling in `scripts/bridge-common.mjs`.

## Tests

`scripts/application-worker.test.mjs`, `scripts/application-host.test.mjs`, `scripts/browser.test.mjs`, `scripts/codex-bridge.test.mjs`, `scripts/claude-bridge.test.mjs`, `scripts/worker-container.test.mjs` (checks Compose/Dockerfile config). CI installs `latexmk texlive-latex-recommended poppler-utils` and PyMuPDF for the worker tests.

## Gotchas

- Container worker is `read_only`, `cap_drop: ALL`, 2 GB memory default, `/tmp` tmpfs 512 MB; host paths must already exist (`create_host_path: false`) and be absolute.
- Native Docker Engine needs `compose.preparation.host.yml` instead of `host.docker.internal` (see `docs/installation.md`).
