# Module: job agent (`src/lib/agent`)

Last analyzed: 2026-11-21, commit 5b5658e (plus uncommitted working-tree changes)

Runs one saved search a day, scores new postings, prepares drafts. Screen: `src/app/(app)/agent`; settings: `src/app/(app)/settings/agent-section.tsx`.

## Files

- `jobs.ts` — job `agent-scan`, key `AGENT_JOB_KEY` = `"agent"`.
- `run.ts` — one run: first page only, drops postings already saved/dismissed/applied or seen (`newPostings()`, dedupe by source+id or `agentDedupeKey()`), scores the newest with `score-posting`, stores `AgentCandidate`.
- `draft.ts` — job `agent-draft`, key `agent-candidate:<id>`; claims SCORED → DRAFTING → DRAFTED; uses `createApplicationFromDocuments()`; creates `origin: AGENT`, `awaitingReview` set.
- `runs.ts` — runs kept in the `agentRuns` setting (not `Job` rows); max 3 runs per 24 h, Run now ≥1 h after last run, caps `agentMaxScores`, `agentMaxDrafts`.
- `schedule.ts` — 15-minute in-process timer; starts the day's run after `agentHour` in `lastKnownTimeZone()`; resets DRAFTING candidates to SCORED at startup.
- `candidates.ts`, `view.ts` (`countAgentQueue()`).

## Edge cases

- `awaitingReview` drafts are hidden from Applications, board, dashboard, inbox and Find jobs until approved.
- Single-instance only (timer in process).
- E2E: `e2e/agent.spec.ts` with fake JSearch and fake AI (`posting_score` in `e2e/fake-ai.mts`).
