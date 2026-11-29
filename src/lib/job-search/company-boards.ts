import "server-only";

import { z } from "zod";

import { fetchPosting } from "@/lib/posting-fetch";

import type { JobSourceAdapter, RequestContext } from "./adapter";
import { jobSearchError } from "./errors";
import { isoDate, matchingPostings } from "./feeds";
import { requestJson } from "./http";
import { MAX_BOARDS, safeLink, type BoardSystem, type CompanyBoard, type FoundPosting, type SearchPage, type SearchQuery } from "./search";
import { employmentTypeOf, plainText, workModeOf } from "./text";

// Company boards: the public job APIs of the applicant tracking systems
// employers post on, for a watchlist of companies the user keeps in
// Settings → Job search. Each board is read whole and searched here. These
// APIs give the employer's own publish date, which job boards often replace
// with the day they copied the posting (employerDate).


const maybeText = z.string().nullish();
const API: Record<BoardSystem, string> = {
  greenhouse: "https://boards-api.greenhouse.io",
  lever: "https://api.lever.co",
  ashby: "https://api.ashbyhq.com",
  recruitee: "https://{slug}.recruitee.com",
  workable: "https://apply.workable.com",
};

const base = (ats: BoardSystem, slug: string, context: RequestContext) =>
  context.baseUrl ? `${context.baseUrl}/${ats}` : API[ats].replace("{slug}", encodeURIComponent(slug));

const posting = (board: CompanyBoard, fields: Omit<FoundPosting, "source" | "externalId" | "via" | "deadline" | "complete"> & { id: string; complete?: boolean }): FoundPosting => ({
  source: "COMPANY_BOARDS",
  externalId: `${board.ats}:${board.slug}:${fields.id}`.slice(0, 500),
  title: fields.title.slice(0, 500),
  company: fields.company.slice(0, 300),
  place: fields.place.slice(0, 300),
  workMode: fields.workMode,
  employmentType: fields.employmentType,
  deadline: null,
  salary: fields.salary.slice(0, 200),
  postedAt: fields.postedAt,
  url: safeLink(fields.url).slice(0, 2000),
  via: board.ats[0].toUpperCase() + board.ats.slice(1),
  description: fields.description.slice(0, 100_000),
  complete: fields.complete ?? true,
});

const greenhouseJob = z.object({ id: z.union([z.number(), z.string()]), title: maybeText, absolute_url: maybeText, location: z.object({ name: maybeText }).nullish(), updated_at: maybeText, first_published: maybeText, content: maybeText, company_name: maybeText });
const leverJob = z.object({ id: z.string(), text: maybeText, hostedUrl: maybeText, categories: z.object({ location: maybeText, commitment: maybeText }).nullish(), workplaceType: maybeText, createdAt: z.number().nullish(), descriptionPlain: maybeText, additionalPlain: maybeText });
const ashbyJob = z.object({ id: z.string(), title: maybeText, location: maybeText, isRemote: z.boolean().nullish(), workplaceType: maybeText, employmentType: maybeText, publishedAt: maybeText, jobUrl: maybeText, descriptionPlain: maybeText, compensation: z.object({ compensationTierSummary: maybeText }).nullish() });
const recruiteeJob = z.object({ id: z.union([z.number(), z.string()]), title: maybeText, location: maybeText, remote: z.boolean().nullish(), hybrid: z.boolean().nullish(), careers_url: maybeText, published_at: maybeText, description: maybeText, requirements: maybeText, employment_type_code: maybeText, company_name: maybeText });
const workableJob = z.object({ shortcode: z.string(), title: maybeText, remote: z.boolean().nullish(), workplace: maybeText, location: z.object({ city: maybeText, country: maybeText }).nullish(), published: maybeText, type: maybeText });

const parsed = <T extends z.ZodType>(schema: T, items: unknown[]) => items.flatMap((item) => { const result = schema.safeParse(item); return result.success ? [result.data as z.output<T>] : []; });
const named = (slug: string) => slug.replace(/[-_.]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

/** Every open job on one company's board. */
export async function boardPostings(board: CompanyBoard, context: RequestContext = {}): Promise<FoundPosting[]> {
  const root = base(board.ats, board.slug, context);
  const get = (path: string, init: { method?: "POST"; body?: string } = {}) =>
    requestJson("COMPANY_BOARDS", new URL(`${root}${path}`), { signal: context.signal, ...init, headers: init.body ? { "content-type": "application/json" } : {} });
  const slug = encodeURIComponent(board.slug);
  switch (board.ats) {
    case "greenhouse": {
      const answer = z.object({ jobs: z.array(z.unknown()) }).safeParse(await get(`/v1/boards/${slug}/jobs?content=true`));
      if (!answer.success) throw jobSearchError("changed", "COMPANY_BOARDS");
      return parsed(greenhouseJob, answer.data.jobs).map((job) => posting(board, {
        id: String(job.id), title: plainText(job.title), company: plainText(job.company_name) || named(board.slug), place: plainText(job.location?.name),
        workMode: workModeOf(job.location?.name), employmentType: null, salary: "", postedAt: isoDate(job.first_published ?? job.updated_at), url: job.absolute_url ?? "",
        // Greenhouse escapes the HTML of its content.
        description: plainText(plainText(job.content)),
      }));
    }
    case "lever": {
      const answer = z.array(z.unknown()).safeParse(await get(`/v0/postings/${slug}?mode=json`));
      if (!answer.success) throw jobSearchError("changed", "COMPANY_BOARDS");
      return parsed(leverJob, answer.data).map((job) => posting(board, {
        id: job.id, title: plainText(job.text), company: named(board.slug), place: plainText(job.categories?.location),
        workMode: workModeOf(job.workplaceType), employmentType: employmentTypeOf(job.categories?.commitment), salary: "", postedAt: isoDate(job.createdAt), url: job.hostedUrl ?? "",
        description: [job.descriptionPlain, job.additionalPlain].filter(Boolean).join("\n\n").trim(),
      }));
    }
    case "ashby": {
      const answer = z.object({ jobs: z.array(z.unknown()) }).safeParse(await get(`/posting-api/job-board/${slug}?includeCompensation=true`));
      if (!answer.success) throw jobSearchError("changed", "COMPANY_BOARDS");
      return parsed(ashbyJob, answer.data.jobs).map((job) => posting(board, {
        id: job.id, title: plainText(job.title), company: named(board.slug), place: plainText(job.location),
        workMode: job.isRemote ? "REMOTE" : workModeOf(job.workplaceType), employmentType: employmentTypeOf(job.employmentType), salary: plainText(job.compensation?.compensationTierSummary),
        postedAt: isoDate(job.publishedAt), url: job.jobUrl ?? "", description: (job.descriptionPlain ?? "").trim(),
      }));
    }
    case "recruitee": {
      const answer = z.object({ offers: z.array(z.unknown()) }).safeParse(await get("/api/offers/"));
      if (!answer.success) throw jobSearchError("changed", "COMPANY_BOARDS");
      return parsed(recruiteeJob, answer.data.offers).map((job) => posting(board, {
        id: String(job.id), title: plainText(job.title), company: plainText(job.company_name) || named(board.slug), place: plainText(job.location),
        workMode: job.remote ? "REMOTE" : job.hybrid ? "HYBRID" : null, employmentType: employmentTypeOf(job.employment_type_code), salary: "",
        postedAt: isoDate(job.published_at), url: job.careers_url ?? "", description: [plainText(job.description), plainText(job.requirements)].filter(Boolean).join("\n\n"),
      }));
    }
    case "workable": {
      const answer = z.object({ results: z.array(z.unknown()) }).safeParse(await get(`/api/v3/accounts/${slug}/jobs`, { method: "POST", body: JSON.stringify({ query: "", location: [], department: [], worktype: [], remote: [] }) }));
      if (!answer.success) throw jobSearchError("changed", "COMPANY_BOARDS");
      return parsed(workableJob, answer.data.results).map((job) => posting(board, {
        id: job.shortcode, title: plainText(job.title), company: named(board.slug), place: [job.location?.city, job.location?.country].filter(Boolean).join(", "),
        workMode: job.remote ? "REMOTE" : workModeOf(job.workplace), employmentType: employmentTypeOf(job.type), salary: "", postedAt: isoDate(job.published),
        // The list has no text; the posting's page has it.
        url: `https://apply.workable.com/${slug}/j/${job.shortcode}/`, description: "", complete: false,
      }));
    }
  }
}

/**
 * The employer's own publish date of a posting on Greenhouse, Lever or Ashby,
 * from its link; null for any other link, or when the board doesn't answer.
 */
export async function employerDate(link: string, context: RequestContext = {}): Promise<string | null> {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const parts = url.pathname.split("/").filter(Boolean);
  try {
    if (/^(boards|job-boards)\.greenhouse\.io$/.test(url.hostname) && parts[1] === "jobs" && parts[2]) {
      const job = greenhouseJob.parse(await requestJson("COMPANY_BOARDS", new URL(`${base("greenhouse", parts[0], context)}/v1/boards/${parts[0]}/jobs/${parts[2]}`), { signal: context.signal }));
      return isoDate(job.first_published ?? job.updated_at);
    }
    if (url.hostname === "jobs.lever.co" && parts.length >= 2) {
      const job = leverJob.parse(await requestJson("COMPANY_BOARDS", new URL(`${base("lever", parts[0], context)}/v0/postings/${parts[0]}/${parts[1]}`), { signal: context.signal }));
      return isoDate(job.createdAt);
    }
    if (url.hostname === "jobs.ashbyhq.com" && parts.length >= 2) {
      const board = await boardPostings({ ats: "ashby", slug: parts[0] }, context);
      return board.find((posting) => posting.externalId.endsWith(`:${parts[1]}`))?.postedAt ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

export const companyBoards: JobSourceAdapter<"COMPANY_BOARDS"> = {
  source: "COMPANY_BOARDS",
  async search(query: SearchQuery, { boards }, _next, context = {}): Promise<SearchPage> {
    const results = await Promise.allSettled(boards.slice(0, MAX_BOARDS).map((board) => boardPostings(board, context)));
    const found = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
    // One board gone or renamed shouldn't hide the others; all of them failing is the source failing.
    if (results.length && results.every((result) => result.status === "rejected")) throw (results[0] as PromiseRejectedResult).reason;
    return { postings: matchingPostings(found, query, { place: true }), next: null };
  },
  // Workable's list has no text: it comes from the posting's page.
  async details(posting) {
    if (posting.complete) return posting.description || null;
    const page = await fetchPosting(posting.url);
    return page.ok ? page.text : null;
  },
  async test({ boards }, context = {}) {
    if (!boards.length) throw jobSearchError("no-key", "COMPANY_BOARDS");
    await boardPostings(boards[0], context);
  },
};
