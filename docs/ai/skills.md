# Design and UX skills

Last updated: 2026-11-29

Project skills live in `.claude/skills/` and are recorded in `skills-lock.json`. Restore them with:

```bash
npx skills@latest experimental_install --frozen-lockfile
```

Add one with `npx skills@1.7.6 add <repo> -s <skill> -a claude-code --copy -y`. After installing or updating a skill, read the SKILL.md files that changed before relying on them, and update this page.

## Installed

| Skill | Repo (HEAD at install, 2026-11-29) | Use |
| --- | --- | --- |
| `frontend-design` | anthropics/skills `e4bb5d9` | Design plan (palette, type, layout) before building a screen |
| `emil-design-eng` | emilkowalski/skills `64eb3de` | Craft standard for components and motion |
| `apple-design` | emilkowalski/skills | Springs, drag, typography |
| `animate` | emilkowalski/skills | Building one animation |
| `choreograph` | emilkowalski/skills | Several elements moving together |
| `animation-performance` | emilkowalski/skills | Keeping motion inside the frame budget |
| `animation-vocabulary` | emilkowalski/skills | Naming motion precisely |
| `review-animations`, `find-animation-opportunities`, `remove-animations` | emilkowalski/skills | Motion reviews at the end of a phase |
| `prototype` | emilkowalski/skills | Comparing variants (only when invoked by name) |
| `pick-ui-library` | emilkowalski/skills | Before adding any UI dependency (only when invoked by name) |
| `break-ui`, `mobile-native` | emilkowalski/skills | QA: worst-case data, phone behaviour |
| `ask-sonner` | emilkowalski/skills | Toasts |
| `web-design-guidelines` | vercel-labs/agent-skills `5a37a63` | UI audit; fetches its rules from vercel-labs/web-interface-guidelines `main` at run time |
| `vercel-react-best-practices`, `vercel-composition-patterns`, `vercel-react-view-transitions` | vercel-labs/agent-skills | React and Next.js code |
| `ui-ux-pro-max` | nextlevelbuilder/ui-ux-pro-max-skill `968fb31` | Style, palette and font lookup, UX guidelines. Its `scripts/` search local CSV data only |

## Read, not installed

Use only their Markdown guidance, from a scratch clone outside the repo:

- `impeccable`: installed globally on 2026-11-30 at the user's request (`~/.claude/skills/impeccable`, linked into `~/.claude-personal/skills`; pbakaus/impeccable `89dd7ea`, v4.12.0, engine 0.1.32 downloaded on first run and checked against `scripts/engine-checksums.txt`). Run it with `IMPECCABLE_NO_TELEMETRY=1`. No design hook is installed. Project files: `PRODUCT.md`, `.impeccable/surfaces/` (commit these); `.impeccable/mocks/`, `review/`, `questions/` ignore themselves.
- `perception-first-design` (skovalik/perception-first-design, pinned at `1704ff6`, CC BY-SA 4.0): `framework/PERCEPTION-FIRST-DESIGN.md`. Not installed: its SKILL.md requires writing to its own log after every use. Credit: "Perception-First Design by Stefan Kovalik / Aurochs".

## In this project

- New screens and panels stay inside the tokens in `src/app/globals.css` (Geist, Newsreader, Plex Mono; `light-dark()` colours; radii 8/12/16 px). See `docs/ai/modules/ui.md`.
- Motion is CSS only. Run `pick-ui-library` before adding a dependency.
- End each UI phase with `web-design-guidelines`, `break-ui`, `mobile-native` and `review-animations`, plus `e2e/accessibility.spec.ts`.
