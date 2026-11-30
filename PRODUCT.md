# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One person: the owner of this self-hosted install, a job seeker applying to industry jobs, research posts and PhD positions in Tunisia and the EU (mostly Germany). They use it at a desk, in long sessions and in short daily check-ins. Phone use is occasional (checking status, reading a posting).

## Product Purpose

Btalalos keeps a whole job search in one place: every application and where it stands, the documents sent with it, and the follow-ups it needs. It also finds postings across many sources, scores them against the profile, and prepares tailored LaTeX CVs, motivation letters and email drafts for review.

Priority, confirmed by the user: tracking applications comes first. Finding and scoring postings is the main way new applications start.

Success: the user always knows what is waiting, what needs a reply or follow-up, and which new postings are worth an application, without reading paragraphs to find out.

## Positioning

Self-hosted and single-user. Documents come from the user's own LaTeX Git repository, one branch and worktree per application, compiled and merged into one PDF package. AI runs through the user's own host CLI agents (Codex, Claude Code). Nothing is ever sent for the user: drafts wait for review.

## Operating Context

- Daily loop: run or reopen a search, triage postings by fit score (save, dismiss, open, score), start an application from the best ones, then track status, replies and follow-ups.
- Sources: JSearch, Bundesagentur für Arbeit, Freehire, Arbeitnow, Remotive, Remote OK, Jobicy, We Work Remotely, Adzuna, a research agent over job boards, and web discovery (Brave).
- Applications are sent by hand (email or portal). A shared Chrome with a tracker extension records portal submissions.
- Gmail and Calendar sync are optional.

## Capabilities and Constraints

- Next.js App Router, React 19, Tailwind 4 tokens in `src/app/globals.css`, radix-based primitives in `src/components/ui/`.
- Terms: a "posting" is a job advert; a "job" is a background task. "Score" is a 0–100 fit score against the profile; postings below the score filter go to the Filtered tab.
- Accessibility is checked by axe (WCAG 2.2 AA) in `e2e/accessibility.spec.ts`.
- Light and dark schemes, chosen by the system or the sidebar switch.

## Brand Commitments

- Name and logo: Btalalos (`src/app/icon.svg`). Fork of Dossier 1.9.2; attribution stays.
- Voice: short, plain sentences. No hype, no filler.
- Visual direction: the user asked for a new visual direction; the current beige-and-serif look is not binding.

Interface rules the user made binding for every screen:

- A posting's score sits in the card's top-right corner: the score ring when scored, an icon button when not.
- Repeated per-item actions (score, save, dismiss, open) are icon buttons with a tooltip and an accessible name.
- Items hidden by a filter or by dismissal show as one short line, such as "16 hidden · Show".
- Statistics show as compact numbers (per source, per status), not prose. Long explanations go in a tooltip or a collapsed section.

## Evidence on Hand

Real data in the dev database: 12 applications, 22 past searches, about 300 postings with scores. No testimonials or public claims; none should be invented.

## Product Principles

1. Status at a glance: where each application stands, and what needs action today.
2. Numbers over prose: counts, scores and dates carry the information; sentences explain only when asked.
3. Fast triage: the next action on a posting or application is one click or one key away.
4. Nothing hidden silently: anything filtered, dismissed or failed is counted and one click from view.
5. The user stays in control: nothing is sent or submitted for them.

## Accessibility & Inclusion

WCAG 2.2 AA: visible focus, 4.5:1 text contrast, 24 px minimum targets, full keyboard use (the posting list already supports arrow keys and `x`). Respect reduced motion.
