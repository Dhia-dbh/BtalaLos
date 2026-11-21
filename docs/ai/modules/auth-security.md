# Module: auth, request security, secrets

Last analyzed: 2026-11-21, commit 5b5658e (plus uncommitted working-tree changes)

Single user, no accounts. Details also in `DEVELOPMENT.md` (Sign-in) and `SECURITY.md`.

## Files

- `src/lib/env.ts` — zod-validated `env` proxy; `parseEnv()`, `checkEnvOnStartup()`, `EnvError`. Requires `DOSSIER_PASSWORD` as an argon2id hash string and `DOSSIER_SECRET` ≥32 chars. `AI_PROVIDERS`, `JOB_SOURCE_NAMES`.
- `src/lib/auth/password-hash.ts` — format `argon2id:m=19456,t=2,p=1:<salt>:<hash>` (no `$`, because `.env` expands `$`). Made by `scripts/hash-password.ts`.
- `src/lib/auth/session.ts` — stateless JWE (A256GCM, key from `DOSSIER_SECRET`) cookie; `getSession()`, `verifySession()`, `decodeSession()`; session carries a password fingerprint so changing the hash signs everyone out.
- `src/lib/auth/login-throttle.ts`, `throttle.ts`, `client-ip.ts` — Postgres `LoginThrottle`: 5 failures/min per IP (last `X-Forwarded-For`), 30 failures/10 min global key `*`; backoff 30 s → 15 min.
- `src/lib/auth/next-path.ts` — safe post-login redirect. `actions.ts` — `signOut()`.
- `src/proxy.ts` — optimistic cookie check + CSP; see `docs/ai/architecture.md`.
- `src/lib/csp.ts` — CSP with per-request nonce.
- `src/lib/action.ts` — `action()`, `publicAction()`, `ActionError` (message shown to user), result `{ok, data, toast?} | {ok:false, error, fieldErrors?}`.
- `src/lib/route.ts` — `route()`, `isSameOrigin()`: 403 cross-origin, 401 signed-out.
- `src/lib/secrets.ts` — `encryptSecret`/`decryptSecret` with per-purpose derived keys: `AI_API_KEY`, `JOB_SOURCE_KEY`, `GOOGLE_TOKEN`, `GOOGLE_CLIENT_SECRET`. Rotating `DOSSIER_SECRET` makes saved keys unreadable.
- `src/lib/pdf/print-token.ts` — token for headless Chromium print pages (`/print/*`).
- `next.config.ts` — `logging.serverFunctions: false` so actions' args (passwords, keys) are not logged.

## Gotchas

- Clear lockout in dev: `docker compose exec db psql -U postgres -d dossier -c 'DELETE FROM "LoginThrottle"'`.
- Host service tokens (`DOSSIER_WORKER_TOKEN`, `DOSSIER_HOST_TOKEN`, `DOSSIER_CODEX_BRIDGE_TOKEN`) are separate and must be ≥32 chars.
