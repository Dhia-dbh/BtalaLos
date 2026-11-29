import "server-only";

import { z } from "zod";

import type { JobSourceAdapter, RequestContext } from "./adapter";
import { jobSearchError } from "./errors";
import { isoDate, matchingPostings } from "./feeds";
import { requestJson } from "./http";
import { safeLink, type FoundPosting, type SearchPage, type SearchQuery } from "./search";
import { employmentTypeOf, plainText } from "./text";

// Jobicy's public API: remote jobs, up to 100 per request, by tag, no key.
// Its terms ask for a link back to Jobicy (SOURCE_INFO).

const BASE = "https://jobicy.com";
const maybeText = z.string().nullish();
const jobSchema = z.object({
  id: z.union([z.number(), z.string()]),
  url: maybeText,
  jobTitle: maybeText,
  companyName: maybeText,
  jobGeo: maybeText,
  jobType: z.union([z.array(z.string()), z.string()]).nullish(),
  pubDate: maybeText,
  jobDescription: maybeText,
  jobExcerpt: maybeText,
  annualSalaryMin: z.union([z.number(), z.string()]).nullish(),
  annualSalaryMax: z.union([z.number(), z.string()]).nullish(),
  salaryCurrency: maybeText,
});
const responseSchema = z.object({ jobs: z.array(z.unknown()).nullish() });

function salaryOf(job: z.output<typeof jobSchema>): string {
  const amounts = [job.annualSalaryMin, job.annualSalaryMax].map(Number).filter((value) => Number.isFinite(value) && value > 0);
  if (!amounts.length) return "";
  const range = [...new Set(amounts)].map((value) => Math.round(value).toLocaleString("en-US")).join("–");
  return [job.salaryCurrency, range, "a year"].filter(Boolean).join(" ");
}

export function postingFromJob(job: z.output<typeof jobSchema>): FoundPosting {
  const description = plainText(job.jobDescription || job.jobExcerpt);
  return {
    source: "JOBICY",
    externalId: String(job.id).slice(0, 500),
    title: plainText(job.jobTitle).slice(0, 500),
    company: plainText(job.companyName).slice(0, 300),
    place: plainText(job.jobGeo).slice(0, 300),
    workMode: "REMOTE",
    employmentType: employmentTypeOf(Array.isArray(job.jobType) ? job.jobType.join(" ") : job.jobType),
    deadline: null,
    salary: salaryOf(job).slice(0, 200),
    postedAt: isoDate(job.pubDate),
    url: safeLink(job.url).slice(0, 2000),
    via: "",
    description: description.slice(0, 100_000),
    complete: Boolean(job.jobDescription),
  };
}

async function jobs(keywords: string, context: RequestContext): Promise<FoundPosting[]> {
  const url = new URL(`${context.baseUrl ?? BASE}/api/v2/remote-jobs`);
  url.searchParams.set("count", "100");
  if (keywords) url.searchParams.set("tag", keywords);
  const answer = responseSchema.safeParse(await requestJson("JOBICY", url, { signal: context.signal }));
  if (!answer.success) throw jobSearchError("changed", "JOBICY");
  return (answer.data.jobs ?? []).flatMap((item) => {
    const job = jobSchema.safeParse(item);
    return job.success ? [postingFromJob(job.data)] : [];
  });
}

export const jobicy: JobSourceAdapter<"JOBICY"> = {
  source: "JOBICY",
  async search(query: SearchQuery, _credentials, _next, context = {}): Promise<SearchPage> {
    return { postings: matchingPostings(await jobs(query.keywords, context), query), next: null };
  },
  details: async (posting) => posting.description || null,
  async test(_credentials, context = {}) {
    await jobs("", context);
  },
};
