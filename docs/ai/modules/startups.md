# Module: Startups (`src/lib/startups`)

Last analyzed: 2026-11-21, commit 5b5658e (plus uncommitted working-tree changes)

Inherited from Dossier (#222). Hiring startups from YC job posts on Hacker News and the monthly "Who is hiring?" thread, ranked against the profile without AI.

## Files

- `types.ts`, `sources/` (source fetchers), `refresh.ts` (Refresh button and daily refresh job), `schedule.ts` (in-process timer; starts only after one manual refresh, stops when the screen is unused).
- `match.ts` — 0–100 fit in code from profile skills; `place.ts` — city/country/remote fit.
- `emails.ts`, `text.ts` — role addresses (jobs@, careers@) from home/careers/contact pages; personal addresses ignored.
- `robots.ts`, `robots-rules.ts` — RFC 9309; unreachable/erroring robots.txt means "not allowed".
- `http.ts` — single identifying user agent.
- `store.ts` — `Startup`, `StartupBlock` models with user state (saved, contacted, dismissed, notes).
- Screen: `src/app/(app)/startups`.
