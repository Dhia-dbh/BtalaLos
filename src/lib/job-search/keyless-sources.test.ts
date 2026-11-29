import { afterEach, describe, expect, it, vi } from "vitest";

import { json, stubFetch } from "@/lib/ai/test-http";

import { arbeitnow } from "./arbeitnow";
import { clearJobSearchCache } from "./cache";
import { boardPostings, companyBoards, employerDate } from "./company-boards";
import { matchingPostings } from "./feeds";
import { jobicy } from "./jobicy";
import { remoteok } from "./remoteok";
import { remotive } from "./remotive";
import { EMPTY_QUERY, type FoundPosting } from "./search";
import { employmentTypeOf, workModeOf } from "./text";
import { postingsFromFeed, weworkremotely } from "./wwr";

const query = { ...EMPTY_QUERY, keywords: "python engineer" };
const recent = new Date(Date.now() - 86_400_000).toISOString();

afterEach(() => {
  vi.unstubAllGlobals();
  clearJobSearchCache();
});

describe("source words", () => {
  it("reads work modes and contracts in the words sources use", () => {
    expect(["remote", "Hybrid (3 days)", "on-site", "TELECOMMUTE", "office", ""].map(workModeOf)).toEqual(["REMOTE", "HYBRID", "ONSITE", "REMOTE", null, null]);
    expect(["Full-time", "FULLTIME", "part_time", "CONTRACTOR", "Internship", "CDD", "freelance", "Vollzeit", "whatever"].map(employmentTypeOf)).toEqual([
      "FULL_TIME", "FULL_TIME", "PART_TIME", "CONTRACT", "INTERNSHIP", "TEMPORARY", "FREELANCE", "FULL_TIME", null,
    ]);
  });
});

describe("matchingPostings", () => {
  const posting = (id: string, extra: Partial<FoundPosting>): FoundPosting => ({
    source: "REMOTIVE", externalId: id, title: "Engineer", company: "Acme", place: "Berlin", workMode: null, employmentType: null, deadline: null,
    salary: "", postedAt: recent, url: `https://jobs.example/${id}`, via: "", description: "", complete: true, ...extra,
  });

  it("keeps postings with every keyword, within the age, remote and place asked for, newest first", () => {
    const postings = [
      posting("a", { title: "Python Engineer", postedAt: new Date(Date.now() - 3 * 86_400_000).toISOString() }),
      posting("b", { title: "Engineer", description: "We use Python." }),
      posting("c", { title: "Java Engineer" }),
      posting("d", { title: "Python engineer", postedAt: new Date(Date.now() - 40 * 86_400_000).toISOString() }),
      posting("e", { title: "Python engineer", place: "Paris", workMode: "REMOTE" }),
    ];
    expect(matchingPostings(postings, query).map((found) => found.externalId)).toEqual(["b", "e", "a", "d"]);
    expect(matchingPostings(postings, { ...query, postedWithin: "week" }).map((found) => found.externalId)).toEqual(["b", "e", "a"]);
    expect(matchingPostings(postings, { ...query, remoteOnly: true }).map((found) => found.externalId)).toEqual(["e"]);
    expect(matchingPostings(postings, { ...query, place: "berlin" }, { place: true }).map((found) => found.externalId)).toEqual(["b", "e", "a", "d"]);
    expect(matchingPostings(postings, { ...query, place: "Munich" }, { place: true }).map((found) => found.externalId)).toEqual(["e"]);
  });
});

describe("remote-job feeds", () => {
  it("Arbeitnow: reads pages until the last and filters them here", async () => {
    const requests = stubFetch((request) => json({
      data: [{ slug: `job-${request.url.searchParams.get("page")}`, company_name: "Acme", title: "Python Engineer", description: "<p>Build</p>", remote: true, url: "https://www.arbeitnow.com/jobs/1", job_types: ["full time"], location: "Berlin", created_at: Math.floor(Date.now() / 1000) }],
      links: { next: request.url.searchParams.get("page") === "1" ? "https://www.arbeitnow.com/api/job-board-api?page=2" : null },
    }));
    const page = await arbeitnow.search(query, {}, null);
    expect(requests.map((request) => request.url.searchParams.get("page"))).toEqual(["1", "2"]);
    expect(page.next).toBeNull();
    expect(page.postings[0]).toMatchObject({ source: "ARBEITNOW", title: "Python Engineer", workMode: "REMOTE", employmentType: "FULL_TIME", description: "Build", complete: true });
  });

  it("Remotive: searches by keyword and marks every job remote", async () => {
    const requests = stubFetch(() => json({ jobs: [{ id: 7, url: "https://remotive.com/remote-jobs/7", title: "Senior Python Engineer", company_name: "Acme", job_type: "full_time", publication_date: recent, candidate_required_location: "Europe", salary: "$100k", description: "<p>Python</p>" }, { title: "invalid" }] }));
    const page = await remotive.search(query, {}, null);
    expect(requests[0].url.searchParams.get("search")).toBe("python engineer");
    expect(page.postings).toHaveLength(1);
    expect(page.postings[0]).toMatchObject({ externalId: "7", place: "Europe", workMode: "REMOTE", employmentType: "FULL_TIME", salary: "$100k" });
  });

  it("Jobicy: asks by tag and reads salaries", async () => {
    const requests = stubFetch(() => json({ jobs: [{ id: 3, url: "https://jobicy.com/jobs/3", jobTitle: "Python Engineer", companyName: "Acme", jobGeo: "EMEA", jobType: ["Full-Time"], pubDate: recent, jobDescription: "<p>Text</p>", annualSalaryMin: 60000, annualSalaryMax: 80000, salaryCurrency: "EUR" }] }));
    const page = await jobicy.search(query, {}, null);
    expect(requests[0].url.searchParams.get("tag")).toBe("python engineer");
    expect(page.postings[0]).toMatchObject({ salary: "EUR 60,000–80,000 a year", employmentType: "FULL_TIME", complete: true });
  });

  it("Remote OK: skips its terms entry and sends a User-Agent", async () => {
    const requests = stubFetch(() => json([{ legal: "Terms" }, { id: 9, position: "Python Engineer", company: "Acme", location: "Worldwide", tags: ["python"], description: "Text", date: recent, url: "https://remoteok.com/remote-jobs/9", salary_min: 90000, salary_max: 120000 }]));
    const page = await remoteok.search(query, {}, null);
    expect(requests[0].headers.get("user-agent")).toMatch(/Btalalos/);
    expect(page.postings).toHaveLength(1);
    expect(page.postings[0]).toMatchObject({ title: "Python Engineer", salary: "USD 90,000–120,000 a year", workMode: "REMOTE" });
  });

  it("We Work Remotely: reads company and role from the RSS title, CDATA included", async () => {
    const xml = `<?xml version="1.0"?><rss><channel><item><title><![CDATA[Acme: Python Engineer]]></title><region>Anywhere</region><type>Full-Time</type><pubDate>${new Date(recent).toUTCString()}</pubDate><guid>https://weworkremotely.com/remote-jobs/acme-python-engineer</guid><link>https://weworkremotely.com/remote-jobs/acme-python-engineer</link><description><![CDATA[<p>Build &amp; ship</p>]]></description></item></channel></rss>`;
    expect(postingsFromFeed(xml)[0]).toMatchObject({ company: "Acme", title: "Python Engineer", place: "Anywhere", employmentType: "FULL_TIME", url: "https://weworkremotely.com/remote-jobs/acme-python-engineer", description: "Build & ship" });
    stubFetch(() => new Response(xml));
    expect((await weworkremotely.search(query, {}, null)).postings).toHaveLength(1);
  });
});

describe("company boards", () => {
  it("reads each system's public board in one shape", async () => {
    stubFetch((request) => {
      const host = request.url.hostname;
      if (host === "boards-api.greenhouse.io") return json({ jobs: [{ id: 1, title: "Python Engineer", absolute_url: "https://boards.greenhouse.io/acme/jobs/1", location: { name: "Berlin (Hybrid)" }, first_published: recent, content: "&lt;p&gt;Text&lt;/p&gt;" }] });
      if (host === "api.lever.co") return json([{ id: "abc", text: "Python Engineer", hostedUrl: "https://jobs.lever.co/acme/abc", categories: { location: "Paris", commitment: "Full-time" }, workplaceType: "onsite", createdAt: Date.now(), descriptionPlain: "Text" }]);
      if (host === "api.ashbyhq.com") return json({ jobs: [{ id: "u1", title: "Python Engineer", location: "Remote", isRemote: true, employmentType: "FullTime", publishedAt: recent, jobUrl: "https://jobs.ashbyhq.com/acme/u1", descriptionPlain: "Text" }] });
      if (host === "acme.recruitee.com") return json({ offers: [{ id: 5, title: "Python Engineer", location: "Lyon", hybrid: true, careers_url: "https://acme.recruitee.com/o/python", published_at: recent, description: "<p>Text</p>", employment_type_code: "fulltime" }] });
      if (host === "apply.workable.com") { expect(request.method).toBe("POST"); return json({ results: [{ shortcode: "W1", title: "Python Engineer", remote: false, workplace: "hybrid", location: { city: "Madrid", country: "Spain" }, published: recent, type: "full" }] }); }
      throw new Error(`unexpected ${host}`);
    });
    const [greenhouse, lever, ashby, recruitee, workable] = await Promise.all(
      (["greenhouse", "lever", "ashby", "recruitee", "workable"] as const).map((ats) => boardPostings({ ats, slug: "acme" })),
    );
    expect(greenhouse[0]).toMatchObject({ externalId: "greenhouse:acme:1", company: "Acme", place: "Berlin (Hybrid)", workMode: "HYBRID", description: "Text", via: "Greenhouse" });
    expect(lever[0]).toMatchObject({ workMode: "ONSITE", employmentType: "FULL_TIME", url: "https://jobs.lever.co/acme/abc" });
    expect(ashby[0]).toMatchObject({ workMode: "REMOTE", employmentType: "FULL_TIME" });
    expect(recruitee[0]).toMatchObject({ workMode: "HYBRID", place: "Lyon" });
    expect(workable[0]).toMatchObject({ workMode: "HYBRID", place: "Madrid, Spain", complete: false, url: "https://apply.workable.com/acme/j/W1/" });
  });

  it("searches the whole watchlist, keeps going past a board that fails, and fails when all do", async () => {
    stubFetch((request) => (request.url.pathname.includes("gone") ? json({}, { status: 404 }) : json({ jobs: [{ id: 1, title: "Python Engineer", absolute_url: "https://boards.greenhouse.io/acme/jobs/1", first_published: recent }] })));
    const page = await companyBoards.search(query, { boards: [{ ats: "greenhouse", slug: "acme" }, { ats: "greenhouse", slug: "gone" }] }, null);
    expect(page.postings).toHaveLength(1);
    await expect(companyBoards.search(query, { boards: [{ ats: "greenhouse", slug: "gone" }] }, null)).rejects.toThrow();
  });

  it("finds the employer's own publish date behind a board link, and nothing for other links", async () => {
    stubFetch((request) => {
      if (request.url.hostname === "boards-api.greenhouse.io") return json({ id: 42, first_published: "2026-11-20T09:00:00Z", updated_at: "2026-11-28T09:00:00Z" });
      if (request.url.hostname === "api.lever.co") return json({ id: "abc", createdAt: Date.parse("2026-11-01T00:00:00Z") });
      throw new Error("unexpected");
    });
    expect(await employerDate("https://job-boards.greenhouse.io/acme/jobs/42?gh_src=x")).toBe("2026-11-20T09:00:00.000Z");
    expect(await employerDate("https://jobs.lever.co/acme/abc/apply")).toBe("2026-11-01T00:00:00.000Z");
    expect(await employerDate("https://www.example.org/jobs/1")).toBeNull();
  });
});
