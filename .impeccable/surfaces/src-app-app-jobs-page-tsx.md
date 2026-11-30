---
version: 1
slug: "src-app-app-jobs-page-tsx"
primary_target: "src/app/(app)/jobs/page.tsx"
related_targets: ["src/app/(app)/layout.tsx"]
---

Scope: Find jobs (/jobs) and the signed-in shell it sits in. Mode: Operate. Applications is the next surface.
Audience and job: one job seeker who triages postings by fit score, then starts and tracks applications. Daily desk sessions; phone for quick checks.
Constraints: PRODUCT.md interface rules (score in the top-right corner, icon buttons for per-item actions, "N hidden · Show", numbers over prose). Light and dark schemes. WCAG 2.2 AA.

## Direction contract

THESIS: Every application is a letter in transit: posted, in the air, or answered. It refuses the category default (grey SaaS grid, one blue accent) and the warm-cream serif look it replaces.

OWN-WORLD: Airmail. Airmail-blue rail (#1d3f8f) with white type; onionskin pale-blue ground (#eef2f7); white sheets; navy ink (#14213d). Airmail red (#c8102e) only for live state: needs action, new reply, failed source. Geist throughout, few sizes, rank by weight; every figure tabular. Signature move: the red-and-blue chevron border of an airmail envelope marks what needs action; the score sits in the card's stamp corner.

STORY: At a glance the user reads how many postings the search found, how many are scored, what is hidden and which source failed; picks the best by score; starts or tracks an application in one click.

FIRST VIEWPORT: Blue rail on the left. "Find jobs" title, tool buttons on the right. Underlined view tabs. One-row search form. Count strip (postings, scored, unscored, "below 65 · Show", searched time) and per-source counts. Posting cards on the left with the score in the stamp corner; the open posting on the right with Start application as the primary action, Track, then icon actions.

FORM: Code-led app shell; candidate 7 of 7 on the grounded list; seed:7ee1b0a443b9ebc7. Raises: Metro Tiles, red reserved for live state; Character Catalog, closed and dismissed items desaturate; Timetable Rack, few sizes, rank by weight; Datamatics, tabular figures.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
