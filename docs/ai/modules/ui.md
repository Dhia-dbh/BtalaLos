# Module: UI — routes and components

Last analyzed: 2026-11-21, commit bc783f4 (plus portal-tracking changes)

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
- Hooks: `src/hooks/use-autosave.ts`, `src/hooks/use-job.ts`.
- `*.test.tsx` run in jsdom with Testing Library (`src/test/setup-dom.ts`).
- Accessibility is checked by `e2e/accessibility.spec.ts` (axe, WCAG 2.2 AA serious/critical). axe's `target-size` (24 px) fails small links that sit close together, such as rows of meta-text links: give them `leading-6`.
- Phone widths: the sidebar never hides, so at 390 px only the collapsed sidebar (cookie `dossier_sidebar=collapsed`) leaves room for the content; application headers still overflow at 320 px. Panels in Overview's one-column grid need `min-w-0`, or long unbroken text (addresses, URLs) widens them. A truncated link's `sr-only` span can still widen the page; use `aria-label` there instead (`company-contacts.tsx`).
