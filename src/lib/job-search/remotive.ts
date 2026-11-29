import "server-only";

import { z } from "zod";

import type { JobSourceAdapter, RequestContext } from "./adapter";
import { jobSearchError } from "./errors";
import { isoDate, matchingPostings } from "./feeds";
import { requestJson } from "./http";
import { safeLink, type FoundPosting, type SearchPage, type SearchQuery } from "./search";
import { employmentTypeOf, plainText } from "./text";

// Remotive's public API: remote jobs, searched by keyword, without a key.
// Its terms ask for a link back and at most a few requests a minute; the
// half-hour cache keeps well under that. Jobs appear 24 hours after posting.

const BASE = "https://remotive.com";
const maybeText = z.string().nullish();
const jobSchema = z.object({
  id: z.union([z.number(), z.string()]),
  url: maybeText,
  title: maybeText,
  company_name: maybeText,
  job_type: maybeText,
  publication_date: maybeText,
  candidate_required_location: maybeText,
  salary: maybeText,
  description: maybeText,
});
const responseSchema = z.object({ jobs: z.array(z.unknown()) });

export function postingFromJob(job: z.output<typeof jobSchema>): FoundPosting {
  return {
    source: "REMOTIVE",
    externalId: String(job.id).slice(0, 500),
    title: plainText(job.title).slice(0, 500),
    company: plainText(job.company_name).slice(0, 300),
    place: plainText(job.candidate_required_location).slice(0, 300),
    workMode: "REMOTE",
    employmentType: employmentTypeOf(job.job_type),
    deadline: null,
    salary: plainText(job.salary).slice(0, 200),
    postedAt: isoDate(job.publication_date),
    url: safeLink(job.url).slice(0, 2000),
    via: "",
    description: plainText(job.description).slice(0, 100_000),
    complete: true,
  };
}

async function jobs(keywords: string, context: RequestContext): Promise<FoundPosting[]> {
  const url = new URL(`${context.baseUrl ?? BASE}/api/remote-jobs`);
  if (keywords) url.searchParams.set("search", keywords);
  url.searchParams.set("limit", "200");
  const answer = responseSchema.safeParse(await requestJson("REMOTIVE", url, { signal: context.signal }));
  if (!answer.success) throw jobSearchError("changed", "REMOTIVE");
  return answer.data.jobs.flatMap((item) => {
    const job = jobSchema.safeParse(item);
    return job.success ? [postingFromJob(job.data)] : [];
  });
}

export const remotive: JobSourceAdapter<"REMOTIVE"> = {
  source: "REMOTIVE",
  async search(query: SearchQuery, _credentials, _next, context = {}): Promise<SearchPage> {
    return { postings: matchingPostings(await jobs(query.keywords, context), query), next: null };
  },
  details: async (posting) => posting.description || null,
  async test(_credentials, context = {}) {
    await jobs("developer", context);
  },
};
