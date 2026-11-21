import "server-only";

import { credentialsFor, loadJobSearchConfig, requestContext } from "./config";
import { JobSearchError } from "./errors";
import { searchAcross } from "./multi";
import { postingDetails, searchPostings } from "./index";
import type { FoundPosting, JobSource, SearchPage, SearchProblem, SearchQuery } from "./search";

// Asking a job source from Find jobs (E14-6): a page of postings, or what
// went wrong in words for the screen. Kept searches are in
// src/lib/posting-searches.ts.

/**
 * One page for `query` from `source`, the one chosen in Settings unless
 * given (a kept search goes on with the source it ran on).
 */
export async function askSource(
  query: SearchQuery,
  { source, next = null }: { source?: JobSource; next?: string | null } = {},
): Promise<({ ok: true; source: JobSource } & SearchPage) | SearchProblem> {
  const config = await loadJobSearchConfig();
  const from = source ?? query.sources?.[0] ?? config.source;
  if (!from) return { ok: false, problem: "off", message: "Choose where to search in Settings → Job search first." };
  if (!query.country && (query.sources ?? [from]).some((source) => source !== "FREEHIRE")) return { ok: false, problem: "no-country", message: "Choose a country to search in. Only Freehire supports all-country browsing." };
  try {
    const page = await searchAcross(query, from, next, (selected, selectedQuery, cursor) => {
      if (!selectedQuery.keywords && selected === "JSEARCH") throw new JobSearchError("changed", "JSearch needs keywords. Enter a topic or select a source supporting broad searches.");
      return searchPostings(selected, credentialsFor(config, selected), selectedQuery, cursor, requestContext(selected));
    });
    return { ok: true, source: from, ...page };
  } catch (error) {
    if (error instanceof JobSearchError) return { ok: false, problem: error.problem, message: error.message };
    throw error;
  }
}

/**
 * The whole text of a posting, from its own source (which may no longer be
 * the one chosen, for a saved posting); null when it can't be had.
 */
export async function fullText(posting: FoundPosting): Promise<string | null> {
  if (posting.complete) return posting.description;
  try {
    return await postingDetails(posting.source, credentialsFor(await loadJobSearchConfig(), posting.source), posting, requestContext(posting.source));
  } catch (error) {
    if (error instanceof JobSearchError) return null;
    throw error;
  }
}
