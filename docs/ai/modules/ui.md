# Module: UI — routes and components

Last analyzed: 2026-11-30, branch ui-overhaul (Airmail UI)

## Routes (`src/app`)

- `(app)/` signed-in group; `layout.tsx` (sidebar, usage-ping dialog, update notice), `page.tsx` dashboard.
- `(app)/applications` (list, board, table; `[id]` detail), `new` (native flow; `new/latex`), `jobs` (Find jobs), `agent`, `startups`, `inbox`, `profile` (+ `profile/import`), `resume` (themes, LaTeX resume workspace), `settings`, `preparation`, `automation` (browser runs), `track` (Track application: record an application without documents; `track-application.tsx`, actions `startTrackReading`, `trackApplication`).
- `login/`, `oauth/authorize/`, `print/[doc]/[id]` and `print/base` (pages rendered to PDF by headless Chromium, `src/lib/pdf/render.ts`), `dev/*` (component/dev pages).
- Each screen folder usually has `page.tsx` (server), `*-screen.tsx` (client), `actions.ts` (Server Actions), `loading.tsx`, `error.tsx`.

## Components (`src/components`)

- `ui/` — primitives on `radix-ui` (button, select, dropdown-menu, tabs, confirm-dialog, …). Class merge helper `src/lib/cn.ts`.
- `documents/` — resume/cover-letter rendering (`document.module.css`, snapshot tests in `__snapshots__`).
- `preparation/` — fork's preparation UI, incl. `overview.tsx` (shows `SubmissionRecord`, `WriteDocuments` from `submission-record.tsx`, `JobFormAnswers` for all types, and `CompanyContacts` with its Follow up section `company-followup.tsx`); `browser/` — browser runs; `email/` — conversation.
- `toast.tsx` — `toast()`, `toastResult()` for action results. `change-status.ts` — status change with Undo.

## Conventions

- Styling: Tailwind 4 (`src/app/globals.css`) plus CSS modules for documents. Fonts bundled in `src/fonts`.
- Visual world: Airmail (`PRODUCT.md`, `.impeccable/surfaces/`). Airmail-blue rail, onionskin ground, white cards, navy ink, Geist for everything (`font-display` for titles). `live` (airmail red) is only for what needs action. Utilities: `rail` remaps tokens inside the sidebar; `airmail-edge` is the chevron border, only on items that need action (Worth a look, selection bar, failed search).
- Icon-only actions use `IconButton` (`src/components/ui/icon-button.tsx`): tooltip plus accessible name. Tests that render one need `TooltipProvider` (`render(..., { wrapper: TooltipProvider })`).
- Hooks: `src/hooks/use-autosave.ts`, `src/hooks/use-job.ts`.
- `*.test.tsx` run in jsdom with Testing Library (`src/test/setup-dom.ts`).
- Accessibility is checked by `e2e/accessibility.spec.ts` (axe, WCAG 2.2 AA serious/critical). axe's `target-size` (24 px) fails small links that sit close together, such as rows of meta-text links: give them `leading-6`.
- Phone widths: under `md` (768 px) `sidebar-frame.tsx` replaces the sidebar with a top bar and a menu sheet (always expanded, closes on navigation, Escape, backdrop or focus leaving). Page gutters use `px-page`/`mx-page` (16 px on phones, 40 px from `sm`); never a fixed `px-10`. Every main screen fits 375 px (checked 2026-11-30). Panels in Overview's one-column grid need `min-w-0`, or long unbroken text (addresses, URLs) widens them. A truncated link's `sr-only` span can still widen the page; use `aria-label` there instead (`company-contacts.tsx`).
