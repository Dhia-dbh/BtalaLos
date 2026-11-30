# Module: UI — routes and components

Last analyzed: 2026-11-30, branch ui-overhaul (Airmail UI)

## Routes (`src/app`)

- `(app)/` signed-in group; `layout.tsx` (sidebar, usage-ping dialog, update notice), `page.tsx` dashboard.
- `(app)/applications` (list, board, table; `[id]` detail), `new` (native flow; `new/latex`), `jobs` (Find jobs), `agent`, `startups`, `inbox`, `profile` (+ `profile/import`), `resume` (themes, LaTeX resume workspace), `settings`, `preparation`, `automation` (browser runs), `track` (Track application: record an application without documents; `track-application.tsx`, actions `startTrackReading`, `trackApplication`).
- `login/`, `oauth/authorize/`, `print/[doc]/[id]` and `print/base` (pages rendered to PDF by headless Chromium, `src/lib/pdf/render.ts`), `dev/*` (component/dev pages, `notFound()` in production): `dev/ui` (component gallery), `dev/postings` (Find jobs results on made-up postings: Markdown posting text, a long fit, every source).
- Each screen folder usually has `page.tsx` (server), `*-screen.tsx` (client), `actions.ts` (Server Actions), `loading.tsx`, `error.tsx`.

## Components (`src/components`)

- `ui/` — primitives on `radix-ui` (button, icon-button, select, dropdown-menu, tabs, card, confirm-dialog, …). `src/lib/cn.ts` only joins class names; it does not merge conflicting ones, so change a Button's height or padding with its `size`, not an extra `min-h-*`.
- `count-strip.tsx` — `CountStrip`: statistics as numbers before words ("295 postings 26 scored"); a `live` count turns red above 0. Used by Find jobs, Applications and the dashboard funnel.
- `score-badge.tsx` — `ScoreRing` (and `scoreColor`): the one way to show a fit score, in the card's top-right corner (Find jobs, Startups, Agent). The old filled `ScoreBadge` is gone.
- `documents/` — resume/cover-letter rendering (`document.module.css`, snapshot tests in `__snapshots__`).
- `preparation/` — fork's preparation UI, incl. `overview.tsx` (shows `SubmissionRecord`, `WriteDocuments` from `submission-record.tsx`, `JobFormAnswers` for all types, and `CompanyContacts` with its Follow up section `company-followup.tsx`); `browser/` — browser runs; `email/` — conversation.
- `toast.tsx` — `toast()`, `toastResult()` for action results. `change-status.ts` — status change with Undo.

## Conventions

- Styling: Tailwind 4 (`src/app/globals.css`) plus CSS modules for documents. Fonts bundled in `src/fonts`.
- Visual world: Airmail (`PRODUCT.md`, `.impeccable/surfaces/`). Airmail-blue rail, onionskin ground, white cards, navy ink, Geist for everything (`font-display` for titles). `live` (airmail red) is only for what needs action. Utilities: `rail` remaps tokens inside the sidebar; `airmail-edge` is the chevron border, only on items that need action (Worth a look, selection bar, failed search).
- Icon-only actions use `IconButton` (`src/components/ui/icon-button.tsx`): tooltip plus accessible name. Repeated per-item actions (Save, Dismiss, Mark as contacted, rename, replace, delete) are icon buttons; a card's one main action stays a text button. Tests that render one need `TooltipProvider` (`render(..., { wrapper: TooltipProvider })`).
- Icons are lucide components, never text glyphs (→ ← ↑ ↓ ↗ × ✓ ▼ ⋯ "+"): an arrow after a forward label, before a back label, `aria-hidden`. Accessible names hold no glyphs ("Read the posting", "Add to profile").
- Items needing action carry `airmail-edge` and a `bg-live` count pill (dashboard Worth a look, Inbox Needs an answer); the rest stay plain cards. Long lists of them show the first few and fold the rest into "6 more · Show".
- Sizes come from the type ramp (`text-label`, `text-meta`, `text-field`, `text-section`, `text-title`); page and dialog titles use `text-title`/`text-section`, not arbitrary pixel sizes. `Card` pads 20 px on phones and 28 px from `sm`. Underline `TabsList`s scroll sideways on narrow screens instead of wrapping (the line is an inset shadow, so the scroll box doesn't clip the active tab's border).
- `EmailTab` (`applications/[id]/email-tab.tsx`) also renders inside the preparation panel with `embedded` (no ground of its own) and `onEdit`/`editor` for the plain-field email editor.
- Hooks: `src/hooks/use-autosave.ts`, `src/hooks/use-job.ts`.
- `*.test.tsx` run in jsdom with Testing Library (`src/test/setup-dom.ts`).
- Accessibility is checked by `e2e/accessibility.spec.ts` (axe, WCAG 2.2 AA serious/critical). axe's `target-size` (24 px) fails small links that sit close together, such as rows of meta-text links: give them `leading-6`.
- Phone widths: under `md` (768 px) `sidebar-frame.tsx` replaces the sidebar with a top bar and a menu sheet (always expanded, closes on navigation, Escape, backdrop or focus leaving). Page gutters use `px-page`/`mx-page` (16 px on phones, 40 px from `sm`); never a fixed `px-10`. Every main screen fits 375 px and passes axe in both schemes (checked 2026-11-30, after the overhaul). Panels in Overview's one-column grid need `min-w-0`, or long unbroken text (addresses, URLs) widens them. A truncated link's `sr-only` span can still widen the page; use `aria-label` there instead (`company-contacts.tsx`).
