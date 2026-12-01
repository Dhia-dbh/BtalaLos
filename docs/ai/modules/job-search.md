# Module: job search, postings, web discovery

Last analyzed: 2026-11-21, commit bc783f4 (plus portal-tracking changes)

## Source adapters — `src/lib/job-search`

- `index.ts` — `ADAPTERS` map over every `PostingSource`; `searchPostings()` (30-min in-memory cache, `cache.ts`), `postingDetails()`, `testSource()`. Logs `JobSearchError` with problem `changed`/`unavailable`.
- Adapters with keys: `jsearch.ts`, `adzuna.ts`, `freehire.ts` (optional key), `arbeitsagentur.ts` (keyless, acceptance). Keyless (migration `20261129180000_posting_sources`): `arbeitnow.ts` (pages of 100, up to 5 per search), `remotive.ts`, `jobicy.ts`, `remoteok.ts` (User-Agent), `wwr.ts` (RSS through `node-html-parser`; CDATA unwrapped, `<guid>` for the link), `company-boards.ts` (`COMPANY_BOARDS` over the `companyBoards` setting, `{ats, slug}` for greenhouse/lever/ashby/recruitee/workable, ≤40; `boardPostings()`, `employerDate(url)` = the employer's publish date for Greenhouse/Lever/Ashby links). `agent-source.ts`: `AGENT` (research agent postings; no search, text from the page). Feed-type sources filter locally with `feeds.ts` `matchingPostings()` (every keyword, age, remote, place for boards; ≤100). Attribution for the keyless boards is in `SOURCE_INFO`.
- Contract `JobSourceAdapter` in `adapter.ts`; HTTP helpers `http.ts` (`requestJson`, `requestText`, GET or POST); text cleanup `text.ts`; country data `countries.ts`. `SOURCE_INFO[source].needsCountry` decides whether a search needs a country (`find.ts`). `searchAcross` allows `MAX_REQUESTS` = 24 requests and every searchable source.
- Settings: `companyBoards` edited in Settings → Job search → Company boards (`settings/company-boards-settings.tsx`, action `saveCompanyBoards`, one `system:name` per line).
- `search.ts` — shared with the browser: `searchQuerySchema`, `foundPostingSchema`, `searchCoverageSchema`, `SearchPage`, URL helpers (`queryFromParams`, `searchHref`, `viewFromParams`), `postingKey`, `linkKey`, `safeLink`. `JOB_SOURCES` (searchable, Settings order) vs `POSTING_SOURCES` (every `PostingSource`, used by the schemas). A posting has `workMode` (`ONSITE|HYBRID|REMOTE`, Prisma enum `WorkMode`), `employmentType` (Prisma enum `EmploymentType`) and `deadline` (`YYYY-MM-DD`), each null when the source doesn't say; there is no `remote` flag any more (`remoteOnly` stays a search filter). Helpers: `WORK_MODE_LABELS`, `EMPLOYMENT_LABELS`, `postingFacts()`, `deadlineDate()`/`deadlineText()` (date column ↔ string), `upgradeFoundPosting()` (a v≤12 posting with `remote`).
- `text.ts` — `plainText`, `fromMarkdown`, `workModeOf()` and `employmentTypeOf()` (source words → enums). Mapping: JSearch `job_is_remote` (true → REMOTE only), `job_employment_type`, `job_offer_expiration_datetime_utc` → deadline; Adzuna `contract_type`/`contract_time`; Freehire `work_mode`; Arbeitsagentur `homeofficeprozent ≥ 100` → REMOTE, `homeofficemoeglich` true → HYBRID, false → ONSITE.
- `sources.ts` — `SOURCE_INFO`, `sourceCovers(source, country)`, Arbeitsagentur notes.
- `config.ts` — `loadJobSearchConfig()` (saved settings over `DOSSIER_JOBS_*`), `credentialsFor()`, `requestContext()` (uses `DOSSIER_JOBS_TEST_BASE_URL` in e2e).
- `multi.ts` (working tree) — `searchAcross()` queries several selected sources, `uniquePostings()`, `mergeCoverage()`.
- `find.ts` — `askSource(query, {source, next})` returns a page or `SearchProblem` (`off`, `no-country`, …); `fullText(posting)`.

- Find jobs UI (`jobs/jobs-screen.tsx`): no search form is always visible. The source search (`SearchForm`) opens from the "Search sources" header button, a tool panel like Interests, Research agent and Web discovery (one open at a time).

## Research agent discovery

- `src/lib/research/types.ts` (shared): settings `researchAi` (`{provider: claude|codex, model, effort}`, default Claude `sonnet` medium), `discoveryBoards` (`{name, url with {keywords}}`, https, never LinkedIn; defaults: the boards of the earlier sessions), `discoveryTitleRules` (`{include, exclude}`, whole-word, defaults from `filt.py`), `titleAllowed()`. Edited in Settings → Job search → Research agent (`settings/research-settings.tsx`, action `saveResearchSettings`).
- `src/lib/research/host.ts` `hostResearch(schema, prompt, key, signal)`: worker kind `research`, one call at a time in-process. Never send the profile.
- `discover.ts`: job `discover-postings` (key `DISCOVERY_JOB_KEY`, registered in `jobs/definitions.ts`), input `{keywords, countries, maxAgeDays, boards}`. Agent JSON (`ANSWER_SCHEMA`: ≤40 postings + per-board status ok/blocked/login/empty). `checkFound()`: drops LinkedIn, pages `fetchHtml` can't load, pages without JobPosting data that don't show the title, titles failing the rules, postings older than the limit; JobPosting fields (`posting-fetch.ts` `jobPostingFromHtml`) win over the agent's; `employerDate()` first for the date. Drops links already dismissed or applied for. Stores a `PostingSearch` with source `AGENT` and per-board coverage. UI: `jobs/agent-discovery.tsx` ("Ask the research agent…", action `startDiscovery`), opens `/jobs?search=<id>` when done. Search profiles: setting `discoveryProfiles` (`discoveryProfileSchema` in `research/types.ts`: `{id, name, keywords, countries, maxAgeDays, boards}`, ≤30); picking one fills the fields (boards no longer set up are skipped); "Update profile" / "Save as new profile" use action `saveDiscoveryProfile` (null id adds).

## Persistence

- `src/lib/postings.ts` — `Posting` table: saved/dismissed/opened/applied postings (`storePosting`, `savePosting`, `dismissPosting`, `openPosting` sets `openedAt`, `postingStates`). `PostingState` has `opened`, `applicationId` and `applied` (the linked application has `sentAt`; otherwise the UI says "Draft"). `unmarkPosting` keeps opened postings.
- Find jobs bulk actions (`src/app/(app)/jobs/actions.ts`): `openPostingsInChrome` (≤10, host `open-tabs` in the shared Chrome, then `openPosting`), `scorePostings` (≤30 `score-posting` jobs). UI: row checkboxes, `x`/shift-click/Escape, `SelectionBar` in `posting-results.tsx`. "Score all unscored" (not with `scoreInClaude`) is a client-side queue in `posting-results.tsx`: three `scorePostings` calls of one posting in flight, `ScoreAllProgress` bar, Stop cancels running jobs (`cancel` in `src/lib/jobs/actions.ts`) and starts no more. It runs only while the page is open.
- `src/lib/tracker-submissions.ts` — an unmatched submission whose link matches an opened, unlinked `Posting` creates the tracked application from it (company, title, place, description) and links it.
- `src/lib/posting-searches.ts` — `PostingSearch` rows: every search with its results (`runSearch`, `loadSearch`, `showMoreFor`, `listSearches`, `removeSearch`). Reopening a search does not query the source.
- `src/lib/posting-scores.ts`, `PostingScore` model — AI fit scores (`score-posting` job).
- Score filter: setting `scoreFilterMin` (default 65, 0 = off; Settings → Job search, `score-filter-settings.tsx`). In a search, postings scored below it are hidden client-side (`posting-results.tsx`) and listed in the Filtered tab (`?view=filtered`, `listFiltered`/`countFiltered` in `src/lib/posting-searches.ts`: raw SQL over `PostingSearch.postings` joined to `PostingScore`, latest search's copy, not dismissed). Nothing is deleted. Scores show as `ScoreRing` (`src/components/score-badge.tsx`, colours `--color-score-*` in `globals.css`). The open posting has a close button; closed, the list shows in columns.

## Web discovery (working tree)

- `src/lib/web-search.ts` — `searchWeb()` via Brave Search API, key in setting `braveSearchKeyEnc` (encrypted with `JOB_SOURCE_KEY`), 1 MB response cap, 20 s timeout.
- Used by `src/app/(app)/jobs/actions.ts` and `src/app/(app)/settings/actions.ts`.
- UI: `src/app/(app)/jobs/web-discovery.tsx`, `search-interests.tsx`, `src/app/(app)/settings/web-search-settings.tsx`.
- Research notes: `docs/research/application-workflows-and-search.md`; benchmark script `scripts/benchmark-job-search.mjs` (public Freehire requests).

## Company contacts

The recruiter follow-up (Brave → LinkedIn) was replaced by company research after sending: see `docs/ai/modules/company-research.md`. `src/lib/web-search.ts` (Brave) remains for Find jobs web discovery.

## Gotchas

- JSearch requires keywords; only Freehire supports browsing without a country.
- Freehire has no radius search (see research doc).
- Freehire leaves `url` empty; the link is `apply_url`, a redirect `https://freehire.me/api/v1/go/<public_slug>?src=web`. Migration `20261130120000_freehire_links` filled older Freehire postings from `externalId`.
- Arbeitsagentur access is unofficial; needs explicit acceptance; the agent never searches it; `DOSSIER_JOBS_ARBEITSAGENTUR=off` removes it.
- Live tests: `JOBS_LIVE=jsearch|adzuna|arbeitsagentur` (see `DEVELOPMENT.md`). Fixtures: `src/test/job-search-fixtures.ts`.
