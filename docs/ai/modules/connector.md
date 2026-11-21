# Module: Claude connector — MCP server (`src/lib/connector`)

Last analyzed: 2026-11-21, commit 5b5658e (plus uncommitted working-tree changes)

Inherited from Dossier (#221). Not the same as the fork's Claude Code preparation adapter.

## Files

- `src/app/api/mcp/route.ts` — MCP endpoint (`@modelcontextprotocol/server`); answers 404 while the connector is off.
- `oauth.ts` — OAuth 2.1 authorization server with Dynamic Client Registration and PKCE (S256 only). Routes: `src/app/api/oauth/{metadata,protected-resource,register,token}`, consent page `src/app/oauth/authorize/page.tsx`. `.well-known` rewrites in `next.config.ts`.
- `tools.ts` — MCP tools: job search, profile, applications, save applications and fit scores.
- `write.ts` — `save_application`: Claude writes documents itself.
- `draft.ts` — `draft_application`: job using Btalalos' own AI model.
- `handoff.ts` — opens a claude.ai chat when no own AI model is configured.
- Settings UI: `src/app/(app)/settings/connector-section.tsx`. `ClaudePaste` model.

## Gotcha

`src/proxy.ts` bypasses the cookie check for connector paths; the routes check the OAuth token themselves.
