import "server-only";

import { fetchPosting } from "@/lib/posting-fetch";

import type { JobSourceAdapter } from "./adapter";
import { jobSearchError } from "./errors";

// AGENT: postings the research agent found on job boards and Btalalos
// checked on their own pages (src/lib/job-search/discover.ts). There's
// nothing to search; a posting's text comes from its page.

export const agentSource: JobSourceAdapter<"AGENT"> = {
  source: "AGENT",
  search: async () => {
    throw jobSearchError("off", "AGENT");
  },
  async details(posting) {
    if (posting.complete) return posting.description || null;
    const page = await fetchPosting(posting.url);
    return page.ok ? page.text : null;
  },
  test: async () => {},
};
