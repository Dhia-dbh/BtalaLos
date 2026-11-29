import { z } from "zod";
import { JobSearchError } from "./errors";
import { JOB_SOURCES, linkKey, postingKey, type FoundPosting, type JobSource, type SearchCoverage, type SearchPage, type SearchQuery, type SearchSource } from "./search";

/** Requests one search may make: sources × (keywords + alternatives). */
export const MAX_REQUESTS = 24;
const cursorSchema = z.object({ version: z.literal(1), entries: z.array(z.object({ source: z.enum(JOB_SOURCES), keywords: z.string().max(200), next: z.string().max(20000) })).max(MAX_REQUESTS) });
type Search = (source: JobSource, query: SearchQuery, next: string | null) => Promise<SearchPage>;

export function uniquePostings(postings: FoundPosting[]): FoundPosting[] {
  const keys = new Set<string>();
  return postings.filter((posting) => {
    const key = posting.url ? linkKey(posting.url) : postingKey(posting);
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
}

export function mergeCoverage(before: SearchCoverage = [], after: SearchCoverage = []): SearchCoverage {
  const merged = new Map(before.map((entry) => [`${entry.source}:${entry.keywords}`, entry]));
  for (const entry of after) {
    const key = `${entry.source}:${entry.keywords}`;
    merged.set(key, { ...entry, loaded: (merged.get(key)?.loaded ?? 0) + entry.loaded });
  }
  return [...merged.values()];
}

export async function searchAcross(query: SearchQuery, primary: SearchSource, next: string | null, search: Search): Promise<SearchPage> {
  const sources = [...new Set(query.sources ?? [primary])];
  const terms = [...new Set([query.keywords, ...(query.alternatives ?? [])].filter(Boolean))];
  if (!terms.length) terms.push("");
  const plan = next?.startsWith("multi:")
    ? cursorSchema.parse(JSON.parse(next.slice(6))).entries
    : next ? [{ source: primary, keywords: query.keywords, next }]
      : sources.flatMap((source) => terms.map((keywords) => ({ source, keywords, next: null })));
  if (plan.length > MAX_REQUESTS || plan.some((entry) => !sources.includes(entry.source) || !terms.includes(entry.keywords))) throw new JobSearchError("changed", "This search continuation no longer matches its sources or queries. Search again.");
  const results = await Promise.allSettled(plan.map((entry) => search(entry.source, { ...query, keywords: entry.keywords }, entry.next)));
  const postings: FoundPosting[] = [], coverage: SearchCoverage = [], entries: z.infer<typeof cursorSchema>["entries"] = [];
  let firstError: unknown;
  let successful = 0;
  results.forEach((result, index) => {
    const entry = plan[index];
    if (result.status === "rejected") {
      if (!(result.reason instanceof JobSearchError)) throw result.reason;
      firstError ??= result.reason;
      coverage.push({ source: entry.source, keywords: entry.keywords, loaded: 0, error: result.reason.message });
      return;
    }
    successful++;
    const page = result.value;
    postings.push(...page.postings);
    const repeated = page.next !== null && page.next === entry.next;
    coverage.push({ source: entry.source, keywords: entry.keywords, loaded: page.postings.length, ...(page.total !== undefined ? { total: page.total } : {}), ...(repeated ? { error: "The source repeated its cursor; pagination stopped. Search again to refresh." } : {}) });
    if (page.next && !repeated) entries.push({ ...entry, next: page.next });
  });
  if (!successful) throw firstError ?? new JobSearchError("changed", "No search queries were available.");
  return { postings: uniquePostings(postings), coverage, next: entries.length ? `multi:${JSON.stringify({ version: 1, entries })}` : null };
}
