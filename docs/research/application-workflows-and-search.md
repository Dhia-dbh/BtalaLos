# Application workflows and vacancy discovery

Research date: 13 November 2026. Implementation branch: `feat/application-workflows-search`.

## Findings from the running installation

The active provider was Freehire. The saved agent query combined `Research Associate PhD AI ML EEG`, Braunschweig, Germany, a 200 km radius and the past month. Freehire does not implement radius search. Its adapter already searched by city and checked the country locally. The interactive search required nonempty keywords, discarded the provider's total and requested only 20 results. These are separate limitations: a small loaded page is not evidence of a small provider catalogue.

The generation settings contained detailed, customized PhD instructions. The preparation code nevertheless required a one-page letter and shortened overflowing content twice. This contradicted the saved instruction to preserve approximately two pages. Job and PhD generation also shared those settings.

Three specialized PhD letters were present in the configured repository but untracked. They depend on untracked shared header files. The general letter had uncommitted edits. Reading only committed editable sources could not supply these new templates. The implementation therefore snapshots explicitly selected working-directory context without changing the originals. LaTeX dependencies are copied verbatim into the isolated application branch, outside AI edit authorization. The selected letter and its comparison diff are retained.

Fit scoring reads the database Profile, not the external CV. Updating that CV does not update the scorer's qualifications. Search interests now have a separate editable setting and enter the scorer as preferences, never as evidence of experience.

## Retrieval experiment

These are public, unauthenticated Freehire requests, with country DE, no city/date/remote filters, one page and a limit of 50. Each mode made seven requests. Raw results retain timestamps, sample source links, request counts, description presence, duplicate counts and latency:

- [Provider-default matching](freehire-loose-2026-11-13.jsonl)
- [All words required](freehire-strict-2026-11-13.jsonl)

| Query | Default: reported total / loaded | All required: reported total / loaded |
| --- | ---: | ---: |
| Empty | 238,801 / 50 | 238,801 / 50 |
| Research Associate PhD AI ML EEG | 1,587 / 50 | 0 / 0 |
| PhD EEG | 71 / 50 | 0 / 0 |
| Doktorand EEG | 12 / 12 | 0 / 0 |
| machine learning | 1,486 / 50 | 615 / 50 |
| AI engineer | 7,463 / 50 | 1,328 / 50 |
| PhD battery | 71 / 50 | 0 / 0 |

All returned rows in these samples had descriptions and distinct URLs within their query. Request latency ranged from 64 to 545 ms. These measurements are a dated sample, not a service-level guarantee. Counts do not establish eligibility, relevance, freshness or coverage of the entire vacancy market. No verified reference set was used, so recall and precision are not reported.

The provider documents that ordinary text queries can drop trailing words. Quotation marks require the words, but do not require an exact contiguous phrase. Thus default matching can retrieve unrelated research roles, while requiring a long list of words can remove everything. Short, independent topic queries and additional sources are needed. The new matching checkbox makes this tradeoff explicit. See [Freehire's query contract](https://freehire.me/docs/api).

Reproduce the measurements without credentials:

```sh
node scripts/benchmark-job-search.mjs --country de --pages 1 --limit 50
node scripts/benchmark-job-search.mjs --country de --pages 1 --limit 50 --strict
```

Use `--queries /path/to/queries.json` for a JSON list of strings. The script rejects more than 24 total page requests. It does not create applications or modify provider accounts.

## Source and tool comparison

| Source/tool | Verified interface and useful capabilities | Limits and decision |
| --- | --- | --- |
| Freehire | Public full-description search, keyword operators, country/city facets, totals and offset pagination. | Selected provider; retain it, expose matching and totals, and increase the batch to 50. Its documented maximum is 100. Topic coverage remains query dependent. [API reference](https://freehire.me/docs/api). |
| JSearch / OpenWeb Ninja | Existing adapter consumes `/search-v2` and its cursor. This is an additional aggregator channel. | Keep existing keys and host selection. Do not assume independent university coverage or a title-only search. Plan quotas apply. [Official documentation](https://www.openwebninja.com/api/jsearch/docs). |
| Adzuna | Country-specific job search with application ID/key, pagination and posting counts. | Existing adapter returns partial descriptions and fetches the original when needed. Retain as another explicit source; preserve attribution. [Official overview](https://developer.adzuna.com/overview). |
| Brave Search | Public web index, query operators, result links/snippets, count/offset and optional freshness controls. | Add an optional encrypted key. Implement indexed recruiter discovery and separate vacancy-page discovery. A web result is a lead, not a verified open job. Freshness concerns a page's reported date, not its application deadline. [Web API](https://api-dashboard.search.brave.com/api-reference/web/search/get), [freshness documentation](https://api-dashboard.search.brave.com/app/documentation/web-search). |
| EURAXESS | Academic vacancy search with research-related metadata and source links. | Implement indexed discovery scoped to its job pages. A supported public vacancy-read API was not established during this research; do not invent an endpoint or confuse publication integrations with retrieval. [Official search](https://euraxess.ec.europa.eu/jobs/search). |
| TheirStack | Documented title and full-description filtering, including description patterns; useful for testing description-only topic matches. | Requires a token and bills returned jobs. Searches require a date or qualifying company filter. Keep as a candidate for a separately funded benchmark rather than silently introducing a paid source. [Official job-search endpoint](https://theirstack.com/en/docs/api-reference/jobs/search_jobs_v1). |
| Greenhouse | Public GET endpoints expose a named company's published jobs; `content=true` includes descriptions. | Strong candidate for monitoring a chosen employer list. It is not a global company-discovery API. Applicant submission needs the employer's key, so do not promise applicant-side API submission. [Job Board API](https://docs.greenhouse.io/job-board.html). |
| Lever | Public postings interface for a named employer, with job descriptions and hosted application links. | Useful for an explicit employer watchlist; does not discover every employer. Read postings through its documented interface; treat application forms separately. [Official postings specification](https://github.com/lever/postings-api). |
| Ashby | Public job-board endpoint provides descriptions, locations, published dates and application URLs for a named board. | Useful for employer monitoring, with board identification required. Added to indexed career-board discovery; no undocumented GraphQL integration. [Official posting API](https://developers.ashbyhq.com/docs/public-job-posting-api). |
| Playwright | Locators, automatic actionability checks, frames, native input/upload methods, persistent browser contexts and traces. | Already installed and integrated. Strengthen the current executor and test concrete portals. There is no universal adapter that guarantees every ATS will work. [Locators](https://playwright.dev/docs/locators), [actions](https://playwright.dev/docs/input), [frames](https://playwright.dev/docs/frames). |

Provider marketing totals are not independent coverage measurements. Current plan prices and account quotas must be checked before buying or increasing a request budget. No new paid account was created.

## Indexed recruiter discovery

The job-only action searches using the recorded company and, when available, named recruiter. It keeps only HTTPS LinkedIn person-profile URLs from the search results. Results remain possible contacts until the user checks them; employer membership does not prove ownership of a particular vacancy.

The first draft uses a neutral greeting until a profile is selected. Generation uses the applicant profile, facts, prepared-document evidence and actual submission records. A custom prompt cannot supply missing qualifications. The message and profile selection persist with revision checks so a slow generation cannot overwrite a newer edit. Refreshing a search preserves the message. The action does not send LinkedIn messages or require Gmail/browser authentication.

LinkedIn prohibits unauthorized scraping and automated activity. Public indexed-link discovery and drafting avoid an authenticated LinkedIn automation dependency. Read the current [LinkedIn guidance](https://www.linkedin.com/help/linkedin/answer/a1341387/prohibited-software-and-extensions) before changing this design.

## Automatic application investigation

The existing host service runs a dedicated browser profile, collects fields and links, accepts structured AI actions, stages checksum-verified PDFs, and separates intermediate navigation from final submission. It records intent before attempting submission and blocks replay after an uncertain result. Manual login, MFA and missing required applicant facts can pause the run. Preserve those explicit pauses.

Concrete defects found and fixed:

1. An observed input could change its name, type or destination semantics before being filled. Compare the current element identity with its observation before acting.
2. An application form could change its submission destination without changing the approval hash. Include form destinations and element identity in that hash.
3. Labels around native selects included option text. Extract the label independently of nested controls.
4. Required custom radio groups were not reliably checked. Verify required values and group selection both before review and at the host submission boundary.

Playwright's auto-waiting proves that an element is actionable; it does not prove the meaning of an answer or authorization to submit. Keep these application checks above the browser executor. Use `setInputFiles`, `fill`, `selectOption` and checked-state operations for their respective controls. See [actionability](https://playwright.dev/docs/actionability) and [authentication state](https://playwright.dev/docs/auth).

The test runner already retains traces on failure. Full production traces can contain applicant documents and portal/session data, so the current audit remains the default. Any production trace capture should have an explicit retention/access design. [Trace Viewer documentation](https://playwright.dev/docs/trace-viewer).

Synthetic validation does not establish compatibility with a live Workday, SuccessFactors or university portal. Live acceptance requires a selected vacancy and manual account access, followed by filling up to review. No live application was submitted during this work.

## Freshness and evaluation limits

A search-engine query returned EURAXESS pages with past deadlines. One [Groningen EEG posting](https://euraxess.ec.europa.eu/jobs/469605) states 29 October 2026. A [TUM listing](https://euraxess.ec.europa.eu/jobs/471429) states 7 November 2026. Both precede the research date. Search crawl dates and “apply” links therefore cannot establish that a vacancy is open. These are examples of the failure mode, not recommendations.

Before measuring retrieval recall, assemble a dated reference set from official employer/university postings, record deadlines and source URLs, and label scientific relevance separately from candidate eligibility. Compare independent sources and query variants against that same set. Report unique open results, precision at a fixed review depth, description completeness, source failures, latency and request cost. Keep unknown deadlines explicitly unknown.

## Tickets

| Ticket | Implementation |
| --- | --- |
| [#17](https://github.com/Dhia-dbh/BtalaLos/issues/17) | Independent job/PhD prompts; old customized prompts retained for PhD; native and LaTeX generation select by application type. |
| [#18](https://github.com/Dhia-dbh/BtalaLos/issues/18) | Visible PhD page limits, run snapshots, consistent generation/shortening/validation; job CV unedited. |
| [#19](https://github.com/Dhia-dbh/BtalaLos/issues/19) | Separate read-only context paths, working-file snapshots, immutable template dependencies and template diff. |
| [#20](https://github.com/Dhia-dbh/BtalaLos/issues/20) | Explicit topic alternatives and configured sources, canonical-URL deduplication, bounded requests and independent continuation. |
| [#21](https://github.com/Dhia-dbh/BtalaLos/issues/21) | Broad and all-country Freehire queries, larger batches, stored source totals and visible failures/exhaustion. |
| [#22](https://github.com/Dhia-dbh/BtalaLos/issues/22) | Editable interests and clear scoring provenance; new scores use preferences without treating them as qualifications. |
| [#23](https://github.com/Dhia-dbh/BtalaLos/issues/23) | Optional encrypted Brave key, connection check and bounded indexed-search client. |
| [#24](https://github.com/Dhia-dbh/BtalaLos/issues/24) | Job-only LinkedIn follow-up action, evidence, editable persistent drafts and stale-write protection. |
| [#25](https://github.com/Dhia-dbh/BtalaLos/issues/25) | Playwright field identity, submission-target, select-label and required-field fixes. |
| [#26](https://github.com/Dhia-dbh/BtalaLos/issues/26) | This research note and reproducible read-only benchmark. |
| [#27](https://github.com/Dhia-dbh/BtalaLos/issues/27) | Separate academic/career-board web discovery with source links and application-URL handoff. |

## Validation recorded in this workspace

- Full unit/component run: 1,389 passed; 31 live-provider tests skipped. The additional unfiltered-browse regression also passed in the focused search suite.
- Database checks passed for search history/continuation, recruiter drafts, export/import, unchanged job CVs, two-page PhD letters and uncommitted template/header snapshots. Tests use an isolated database with a required `_test` suffix.
- Worker runtime: 13 passed, including exact dependency copies, path restrictions and template comparisons.
- Chromium portal runtime: 13 passed, including changed field identities/destinations and required custom radio groups.
- Chromium UI acceptance passed for prompt separation, persisted recruiter drafts, PhD exclusion, normal application creation, search/pagination/scoring, alternative-query coverage and missing web-search-key recovery. Screenshots were inspected.
- Production build, type checking, `git diff --check`, and scoped ESLint on 61 changed source/test files passed.
- Full-repository lint still reports seven existing `no-explicit-any` errors in `data/profile-reconciliation-20261104/apply.ts` and one existing unused-variable warning in `src/components/preparation/library.tsx`. Those unrelated files were preserved.
- Firefox was not installed. Keyed Brave searches were not run because no key was configured. These limitations do not change the recorded Freehire measurements.

The running worker was reloaded, both workflows' configured context files were inspected successfully, and the app health endpoint returned HTTP 200. The previous non-secret prompt/project settings were saved under `data/backups/workflow-settings-before-2026-11-13.json`. Saved prompt text and the external repository's existing changes were preserved. Tickets remain open for code review; the implementation is local to the workspace branch.
