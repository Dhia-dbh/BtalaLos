"use client";

import { PostingResults } from "@/app/(app)/jobs/posting-results";
import { TooltipProvider } from "@/components/ui/tooltip";
import { EMPTY_QUERY, type ShownPosting } from "@/lib/job-search/search";

// Made-up postings, nothing here is a real employer or advert.
const state = { postingId: null, saved: false, dismissed: false, opened: false, applicationId: null, applied: false, score: null };
const base = { workMode: null, employmentType: null, deadline: null, salary: "", postedAt: null, via: "", complete: true } as const;

const MARKDOWN = `# About Demo Ledger
Demo Ledger is a **made-up company** for this page.

## What you'll do
- Build the screens people use to reconcile accounts, from the first sketch to the release, together with design and support.
- Keep the test suite fast.
* Review code with care, and write down what you learn so the next person starts further ahead than you did.

**Benefits**
• Flexible hours
• A long bullet that wraps onto a second line at every width, to show that its text hangs under the first word, not under the bullet.

#LI-DEMO`;

const POSTINGS: ShownPosting[] = [
  {
    ...base,
    source: "FREEHIRE",
    externalId: "demo-markdown",
    title: "Software Engineer (demo)",
    company: "Demo Ledger",
    place: "Berlin, Germany",
    url: "https://example.com/demo-markdown",
    description: MARKDOWN,
    state,
  },
  {
    ...base,
    source: "JOBICY",
    externalId: "demo-fit",
    title: "Backend Developer (demo)",
    company: "Sample Freight",
    place: "Remote",
    url: "https://example.com/demo-fit",
    description: "A short made-up posting.",
    state: {
      ...state,
      score: {
        score: 82,
        reasons: Array.from({ length: 6 }, (_, index) => `Made-up reason ${index + 1}: the posting asks for something the profile has, said at enough length to wrap over two lines here.`),
        redFlags: ["Made-up red flag: German at C1 is required."],
      },
    },
  },
  ...(["ARBEITNOW", "REMOTEOK", "JSEARCH", "ARBEITSAGENTUR", "REMOTIVE", "WEWORKREMOTELY"] as const).map((source, index) => ({
    ...base,
    source,
    externalId: `demo-${index}`,
    title: `Example role ${index + 1} (demo)`,
    company: "Example Co",
    place: "Munich, Germany",
    url: `https://example.com/demo-${index}`,
    description: "A short made-up posting.",
    state,
  })),
];

/** Find jobs' results on demo data, as a kept search. */
export function PostingsDemo({ today }: { today: string }) {
  return (
    <TooltipProvider>
      <main className="min-h-dvh bg-surface pt-8">
        <p className="px-page pb-6 text-meta text-muted">Demo data: every posting on this page is made up.</p>
        <PostingResults
          mode="search"
          today={today}
          minScore={65}
          search={{
            id: "demo",
            source: "FREEHIRE",
            query: { ...EMPTY_QUERY, keywords: "Software Engineer", country: "de" },
            ranAt: "on Thu 1 Oct at 18:20",
            coverage: [
              { source: "FREEHIRE", keywords: "Software Engineer", loaded: 1, total: 12422 },
              { source: "JOBICY", keywords: "Software Engineer", loaded: 1 },
              { source: "ADZUNA", keywords: "Software Engineer", loaded: 0, error: "The key was refused." },
            ],
            postings: POSTINGS,
            next: null,
          }}
          onSearchAgain={() => {}}
          searching={false}
        />
      </main>
    </TooltipProvider>
  );
}
