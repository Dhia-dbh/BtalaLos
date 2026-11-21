# Module: Google — Gmail and Calendar (`src/lib/google`)

Last analyzed: 2026-11-21, commit 5b5658e (plus uncommitted working-tree changes)

Inherited from Dossier. Optional; configured in Settings → Google or `DOSSIER_GOOGLE_CLIENT_ID/SECRET`.

## Files

- `oauth.ts` — authorization-code flow with offline access; routes `src/app/api/google/connect` and `callback`.
- `account.ts` — connected account; access tokens in memory only, refresh token encrypted (`GOOGLE_TOKEN` in `src/lib/secrets.ts`).
- `gmail.ts`, `mime.ts`, `send.ts` — sending application emails with PDFs and replies; each send is a separate confirmed request.
- `sync.ts` — `startInboxSchedule()`: in-process timer, new mail matched to applications (`matching.ts`), stored as `EmailMessage`, classified by AI (`classifyReply`).
- `inbox-data.ts` — inbox and Conversation tab data.
- `calendar.ts`, `availability.ts`, `slots.ts`, `calendar-data.ts` — free slots, interview events, dashboard calendar.
- `endpoints.ts` — all Google URLs; e2e redirects them to `e2e/fake-google.mts` via `DOSSIER_GOOGLE_TEST_BASE_URL`.
- `origin.ts` — public address: `DOSSIER_PUBLIC_URL`, then forwarded headers, then request.
- `errors.ts` — `GoogleProblem` kinds.

## Notes

- Fork adds a separate Gmail path through the host browser (`src/lib/browser`, setting `gmailBrowserEmail`) that does not use the Gmail API.
- Unpublished OAuth consent screens expire access after 7 days (per `.env.example`).
