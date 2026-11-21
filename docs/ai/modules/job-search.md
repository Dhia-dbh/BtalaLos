# Module: job search, postings, web discovery

Last analyzed: 2026-11-21, commit 5b5658e (plus uncommitted working-tree changes)

## Source adapters — `src/lib/job-search`

- `index.ts` — `ADAPTERS` map (`JSEARCH`, `ADZUNA`, `FREEHIRE`, `ARBEITSAGENTUR`); `searchPostings()` (30-min in-memory cache, `cache.ts`), `postingDetails()`, `testSource()`. Logs `JobSearchError` with problem `changed`/`unavailable`.
- Adapters: `jsearch.ts`, `adzuna.ts`, `freehire.ts`, `arbeitsagentur.ts`; contract `JobSourceAdapter` in `adapter.ts`; HTTP helper `http.ts`; text cleanup `text.ts`; country data `countries.ts`.
- `search.ts` — shared with the browser: `searchQuerySchema`, `foundPostingSchema`, `searchCoverageSchema`, `SearchPage`, URL helpers (`queryFromParams`, `searchHref`, `viewFromParams`), `postingKey`, `linkKey`, `safeLink`.
- `sources.ts` — `SOURCE_INFO`, `sourceCovers(source, country)`, Arbeitsagentur notes.
- `config.ts` — `loadJobSearchConfig()` (saved settings over `DOSSIER_JOBS_*`), `credentialsFor()`, `requestContext()` (uses `DOSSIER_JOBS_TEST_BASE_URL` in e2e).
- `multi.ts` (working tree) — `searchAcross()` queries several selected sources, `uniquePostings()`, `mergeCoverage()`.
- `find.ts` — `askSource(query, {source, next})` returns a page or `SearchProblem` (`off`, `no-country`, …); `fullText(posting)`.

## Persistence

- `src/lib/postings.ts` — `Posting` table: saved/dismissed/applied postings (`storePosting`, `savePosting`, `dismissPosting`, `postingStates`).
- `src/lib/posting-searches.ts` — `PostingSearch` rows: every search with its results (`runSearch`, `loadSearch`, `showMoreFor`, `listSearches`, `removeSearch`). Reopening a search does not query the source.
- `src/lib/posting-scores.ts`, `PostingScore` model — AI fit scores (`score-posting` job).

## Web discovery (working tree)

- `src/lib/web-search.ts` — `searchWeb()` via Brave Search API, key in setting `braveSearchKeyEnc` (encrypted with `JOB_SOURCE_KEY`), 1 MB response cap, 20 s timeout.
- Used by `src/app/(app)/jobs/actions.ts`, `src/app/(app)/settings/actions.ts`, `src/lib/recruiter-followup-service.ts`.
- UI: `src/app/(app)/jobs/web-discovery.tsx`, `search-interests.tsx`, `src/app/(app)/settings/web-search-settings.tsx`.
- Research notes: `docs/research/application-workflows-and-search.md`; benchmark script `scripts/benchmark-job-search.mjs` (public Freehire requests).

## Recruiter follow-up (working tree)

`src/lib/recruiter-followup.ts` (`linkedInProfile`, `recruiterSearchQuery`), `src/lib/recruiter-followup-service.ts` (`findRecruiter`, `draftRecruiterFollowup`, `saveRecruiterFollowup`), route `src/app/api/recruiter/[action]/route.ts` (`find`, `generate`, `save`), model `RecruiterFollowup`. JOB applications only, not while `awaitingReview`.

## Gotchas

- JSearch requires keywords; only Freehire supports browsing without a country.
- Freehire has no radius search (see research doc).
- Arbeitsagentur access is unofficial; needs explicit acceptance; the agent never searches it; `DOSSIER_JOBS_ARBEITSAGENTUR=off` removes it.
- Live tests: `JOBS_LIVE=jsearch|adzuna|arbeitsagentur` (see `DEVELOPMENT.md`). Fixtures: `src/test/job-search-fixtures.ts`.
