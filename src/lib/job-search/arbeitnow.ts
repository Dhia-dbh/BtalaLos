import "server-only";

import { z } from "zod";

import type { JobSourceAdapter, RequestContext } from "./adapter";
import { jobSearchError } from "./errors";
import { isoDate, matchingPostings } from "./feeds";
import { requestJson } from "./http";
import { safeLink, type FoundPosting, type SearchPage, type SearchQuery } from "./search";
import { employmentTypeOf, plainText } from "./text";

// Arbeitnow's public job board API: jobs in Germany and remote, newest
// first, 100 a page, no key and no search of its own, so pages are filtered
// here. It's free to use with a link back (SOURCE_INFO).

const BASE = "https://www.arbeitnow.com";
const MAX_PAGES = 5;
const maybeText = z.string().nullish();
const jobSchema = z.object({
  slug: z.string().min(1),
  company_name: maybeText,
  title: maybeText,
  description: maybeText,
  remote: z.boolean().nullish(),
  url: maybeText,
  job_types: z.array(z.string()).nullish(),
  location: maybeText,
  created_at: z.number().nullish(),
});
const responseSchema = z.object({ data: z.array(z.unknown()), links: z.object({ next: z.string().nullish() }).nullish() });

export function postingFromJob(job: z.output<typeof jobSchema>): FoundPosting {
  return {
    source: "ARBEITNOW",
    externalId: job.slug.slice(0, 500),
    title: plainText(job.title).slice(0, 500),
    company: plainText(job.company_name).slice(0, 300),
    place: plainText(job.location).slice(0, 300),
    workMode: job.remote ? "REMOTE" : null,
    employmentType: employmentTypeOf((job.job_types ?? []).join(" ")),
    deadline: null,
    salary: "",
    postedAt: isoDate(job.created_at),
    url: safeLink(job.url).slice(0, 2000),
    via: "",
    description: plainText(job.description).slice(0, 100_000),
    complete: true,
  };
}

async function page(number: number, context: RequestContext): Promise<{ postings: FoundPosting[]; more: boolean }> {
  const url = new URL(`${context.baseUrl ?? BASE}/api/job-board-api`);
  url.searchParams.set("page", String(number));
  const answer = responseSchema.safeParse(await requestJson("ARBEITNOW", url, { signal: context.signal }));
  if (!answer.success) throw jobSearchError("changed", "ARBEITNOW");
  const postings = answer.data.data.flatMap((item) => {
    const job = jobSchema.safeParse(item);
    return job.success ? [postingFromJob(job.data)] : [];
  });
  return { postings, more: Boolean(answer.data.links?.next) };
}

export const arbeitnow: JobSourceAdapter<"ARBEITNOW"> = {
  source: "ARBEITNOW",
  async search(query: SearchQuery, _credentials, next, context = {}): Promise<SearchPage> {
    const start = next === null ? 1 : Number(next.replace(/^page:/, ""));
    if (!Number.isInteger(start) || start < 1 || start > 50) throw jobSearchError("changed", "ARBEITNOW");
    const found: FoundPosting[] = [];
    let number = start, more = true;
    for (; more && number < start + MAX_PAGES; number++) {
      const result = await page(number, context);
      found.push(...result.postings);
      more = result.more;
    }
    return { postings: matchingPostings(found, query), next: more ? `page:${number}` : null };
  },
  details: async (posting) => posting.description || null,
  async test(_credentials, context = {}) {
    await page(1, context);
  },
};
