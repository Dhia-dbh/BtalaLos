# UI audit

Last updated: 2026-11-30, branch `ui-overhaul`. Method: Impeccable `audit` (code and rendered screens at 375 and 1280 px, shared Chrome) plus the Vercel Web Interface Guidelines. Impeccable's detector reported no findings in the source.

Delete any finding you disagree with before fixing starts.

## Status after the overhaul (2026-11-30)

Every screen had a pass, one commit per screen on `ui-overhaul`. Final check: axe (WCAG 2.2 AA, serious/critical) is clean on Dashboard, Applications (board and table), Track, Find jobs, Agent, Startups, Inbox, Profile, Resume, Settings, New LaTeX application, Preparation, Automation and an application's page, in both schemes; none of them scrolls sideways at 375 px. Full `test` passes (2015, 31 skipped); `typecheck` passes; `lint` fails only on the git-ignored `data/` file.

- **Find jobs**: the findings below were worked through in commits 7378ee3 to 7d7c770: mobile shell, count strip, per-source counts, compact search form, icon actions, confirmed clearing, clamped places, Markdown posting text, ring colours with dark variants, a tab bar, and one score component. The finish review's last verdict was "ship" for the items it scored, not for the whole screen.
- **Dashboard**: what needs action (Worth a look, calendar) comes first; the time filter scopes only the figures under it; five follow-ups show and the rest fold into "6 more · Show"; quiet rows say "No news for 32 days." with Follow up.
- **Applications**: a count strip instead of a sentence, one toolbar, filter chips, and table rows that stack on phones.
- **Application page**: package actions in their card, Edit email among the email's actions, drawn chevrons, tabs that scroll on phones.
- **Inbox**: one panel to connect Gmail; Needs an answer carries the airmail edge and a red count while replies wait.
- **Startups and Agent**: the score ring in the card's corner; per-card actions are icon buttons in one row.
- **Track, New application, Preparation, Automation**: forms on the page gutter, options two to a row, row tools as icons, no duplicated titles.
- **Across the app**: lucide icons instead of text glyphs; titles and dialog titles on the type ramp; cards pad 20 px on phones.

Open:

- Impeccable's detector still reports 18 items: white paper and print colours in the document CSS and themes (intended), the browser `theme-color`, and 11 px count badges in the rail, the unit toolbar and the theme picker.
- Preparation's document Delete runs without a confirmation.
- Some "Who is hiring?" startups carry their whole pitch in the location; the card clamps it to two lines, and the parser could split it.
- Find jobs' view and tool state isn't in the URL.

## Find jobs (`/jobs`)

### Health score

| # | Dimension | Score | Key finding |
|---|-----------|-------|-------------|
| 1 | Accessibility | 3 | Keyboard list, live regions and focus rings work; destructive header action has no confirmation |
| 2 | Performance | 2 | All 295 postings render at once (page 39,800 px tall at 1280 px) |
| 3 | Theming | 3 | Tokens throughout; score ring colours are fixed hex with no dark variants |
| 4 | Responsive | 1 | At 375 px the page is 565 px wide; text wraps one word per line |
| 5 | Implementation integrity | 2 | Same posting actions in three places with different forms; one-line JSX panels |
| | **Total** | **11/20** | **Acceptable: significant work needed** |

### P0 Blocking

- **[P0] Pages overflow at phone width.** `src/app/(app)/sidebar-frame.tsx:54` keeps the sidebar 260 px wide at every width, and screens use fixed `px-10`/`mx-10`. At 375 px every screen except Automation scrolls sideways (Find jobs 565 px, Applications 728 px, Profile 753 px). Fix: below `lg`, replace the sidebar with a top bar and a menu sheet; use responsive page gutters. Command: `adapt`.

### P1 Major

- **[P1] Score on an unscored card is a text pill.** `posting-results.tsx:612-627`: a dashed "Score" pill that reads as a label, not a button. Rule: score in the top-right corner, an icon button when unscored. Command: `polish`.
- **[P1] Result statistics are a sentence.** `posting-results.tsx:345-385`: "295 postings from Freehire, JSearch, Bundesagentur für Arbeit, … more to come · searched yesterday at 20:35", then three text links in different styles. The counts that matter (total, scored, unscored, hidden, filtered) are not comparable at a glance. Rule: numbers, not prose; "16 hidden · Show". Command: `distill`.
- **[P1] Per-source totals are buried.** `posting-results.tsx:389`: a collapsed `<details>` with a disclaimer paragraph and lines like "Freehire · Software Engineer: 50 loaded / 1,203 reported by source". Show per-source counts as numbers; keep the disclaimer in a tooltip. Command: `distill`.
- **[P1] Results start below the fold.** `jobs-screen.tsx:170-173`: three collapsed panels (search interests, research agent, web discovery) and a 570 px form come before the results; at 1280 × 900 the first posting starts at y ≈ 1,270. Move the secondary tools out of the main column (header actions or a side sheet) and keep the form to one row with "More options". Command: `layout`.
- **[P1] Search form shows all help at once.** `jobs-screen.tsx:250-271`: eight source checkboxes, an always-open "Alternative searches" textarea and three help paragraphs. Collapse sources to a "Sources (8)" menu and help into hints. Command: `distill`.
- **[P1] Detail actions have no hierarchy.** `posting-results.tsx:795-832`: Start application, then six secondary buttons of equal weight over two rows (Track, Save, Open in Chrome, Open posting, Score, Dismiss). Keep Start application and Track as buttons; make Save, Open, Score and Dismiss icon buttons with tooltips. Command: `layout`.
- **[P1] Destructive header action without confirmation.** `jobs-screen.tsx:108`: "Clear scores and search cache" runs on one click and is the page's only header action. Move it to an overflow menu and confirm it. Vercel: destructive actions need confirmation or undo. Command: `harden`.

### P2 Minor

- **[P2] Long places wrap over four lines.** `posting-results.tsx:589`: "Remote, United States; Canada; Germany; India; …". Clamp to one line with the full text in a tooltip. Command: `harden`.
- **[P2] All postings render at once.** `posting-results.tsx:559`: 295 cards with no paging or `content-visibility`. Vercel: lists over 50 items should virtualise. Command: `optimize`.
- **[P2] Posting text shows raw Markdown.** `posting-results.tsx:855`: `**About Griffin**` appears literally. Command: `harden`.
- **[P2] Score ring colours lack dark variants and contrast.** `globals.css:91-95`: fixed hex; the lime band (`#c8fd03`) on the light card is about 1.1:1, below the 3:1 non-text minimum (WCAG 1.4.11). Command: `colorize`.

### P3 Polish

- **[P3] View tabs look like chips.** `jobs-screen.tsx:287-302`: bordered pill links, the same style as filters. Use a tab bar. Command: `polish`.
- **[P3] Two score components.** `src/components/score-badge.tsx`: `ScoreBadge` and `ScoreRing` show the same value differently. Command: `polish`.

### Patterns

- Fixed `px-10`/`mx-10` gutters on every screen; no mobile shell.
- Secondary text explains instead of showing numbers (header description, form help, coverage disclaimer).
- Per-item actions are text buttons repeated in the list, the detail pane and the selection bar.

### Positive findings

- The posting list supports Up/Down, `x` to select, Shift-range and Escape (`posting-results.tsx:536-556`).
- Status changes are announced (`role="status"`), toggles use `aria-pressed`, and the focus ring meets 3:1 (`globals.css:220`).
- Motion is opt-in with `motion-safe:`; colour tokens document their contrast.

### Recommended order

1. [P0] `adapt`: mobile shell and gutters (all screens).
2. [P1] `distill`: result statistics, coverage, search form.
3. [P1] `layout`: move secondary tools out of the main column; detail action hierarchy.
4. [P1] `polish`: score icon button in the card corner; tab bar.
5. [P1] `harden`: confirm clearing scores; clamp places; render Markdown.
6. [P2] `optimize`: page the list.
7. `polish` last.

## Vercel Web Interface Guidelines review (Find jobs and shell, 2026-11-30)

Files: `src/app/(app)/jobs/*.tsx`, `src/app/(app)/sidebar-frame.tsx`, `src/app/(app)/nav-links.tsx`, `src/components/ui/icon-button.tsx`, `src/components/page-header.tsx`, `src/app/globals.css`, `src/app/layout.tsx`.

Fixed:

- `posting-results.tsx`: hidden-count link and toggle had `aria-label`s that didn't contain their visible text (WCAG 2.5.3); the visible text is now the name.
- `posting-results.tsx`: 295 cards rendered with full layout; list items now use `content-visibility: auto`.
- `sidebar-frame.tsx`: phone menu sheet now contains overscroll and closes when focus leaves it.
- `globals.css`: `touch-action: manipulation` and a themed tap highlight on controls.
- `layout.tsx`: `theme-color` matches the rail's top bar.

Fixed later in the overhaul: the search placeholders end with "…" and the fields have `name` and `autocomplete`; posting text renders headings, bold and bullets.

Open:

- `jobs-screen.tsx`: view and tool state (open tool panel, More options) isn't in the URL.
