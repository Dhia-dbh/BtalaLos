import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestClient, resetDatabase } from "@/test/db";

const db = createTestClient();
const state = vi.hoisted(() => ({ answer: null as unknown, prompts: [] as string[], pages: new Map<string, string>() }));
vi.mock("@/lib/prisma", () => ({ get prisma() { return db; } }));
vi.mock("@/lib/research/host", () => ({ hostResearch: async (_schema: unknown, prompt: string) => { state.prompts.push(prompt); return state.answer; } }));
vi.mock("./company-boards", () => ({ employerDate: async (url: string) => (url.includes("greenhouse") ? "2026-11-27T08:00:00.000Z" : null) }));
vi.mock("@/lib/posting-fetch", async (original) => ({
  ...(await original<typeof import("@/lib/posting-fetch")>()),
  fetchHtml: async (url: string) => (state.pages.has(url) ? { ok: true, html: state.pages.get(url), url } : { ok: false, error: "HTTP 404" }),
}));

import { saveSettings } from "@/lib/settings-data";
import { titleAllowed } from "@/lib/research/types";

import { discoverPostingsJob, discoveryPrompt } from "./discover";

const jsonLd = (posting: Record<string, unknown>) => `<html><head><script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "JobPosting", ...posting })}</script></head><body>Job</body></html>`;
const found = (url: string, extra: Record<string, unknown> = {}) => ({ title: "Python Developer", company: "Acme", url, place: "Paris", workMode: null, employmentType: null, postedAt: null, board: "HelloWork", ...extra });
const context = { id: "job-1", step: async () => {}, signal: new AbortController().signal };

beforeEach(async () => {
  await resetDatabase(db);
  state.prompts = [];
  state.pages = new Map();
  await saveSettings({ discoveryBoards: [{ name: "HelloWork", url: "https://www.hellowork.com/fr-fr/emploi/recherche.html?k={keywords}" }, { name: "Bayt", url: "https://www.bayt.com/en/jobs/{keywords}-jobs/" }] });
});
afterAll(() => db.$disconnect());

describe("discovery", () => {
  it("asks for the chosen boards with the keywords filled in, and forbids LinkedIn", () => {
    const prompt = discoveryPrompt({ keywords: "python developer", countries: ["fr"], maxAgeDays: 3, boards: ["HelloWork"] }, [{ name: "HelloWork", url: "https://h.example/?k={keywords}" }], new Date("2026-11-29T00:00:00Z"));
    expect(prompt).toContain("- HelloWork: https://h.example/?k=python%20developer");
    expect(prompt).toContain("Never visit linkedin.com");
    expect(prompt).toContain("Countries: FR. Posted within the last 3 days (today is 2026-11-29)");
  });

  it("matches title words whole, case-insensitively", () => {
    const rules = { include: ["Python", "ML"], exclude: ["senior", "lead"] };
    expect(titleAllowed("Python Developer (m/w/d)", rules)).toBe(true);
    expect(titleAllowed("Senior Python Developer", rules)).toBe(false);
    expect(titleAllowed("HTML Integrator", rules)).toBe(false);
    expect(titleAllowed("Leadership coach", { include: [], exclude: ["lead"] })).toBe(true);
  });

  it("keeps only postings it could check on their own page, newer than the limit and not seen before", async () => {
    const now = Date.now();
    state.pages.set("https://www.hellowork.com/fr-fr/emplois/1.html", jsonLd({ title: "Développeur Python", hiringOrganization: { name: "Acme SAS" }, jobLocationType: "TELECOMMUTE", employmentType: "FULL_TIME", datePosted: new Date(now - 86_400_000).toISOString(), validThrough: "2026-12-31", description: "<p>Build things</p>" }));
    state.pages.set("https://boards.greenhouse.io/acme/jobs/7", `<html><body><main>Python Developer at Acme. ${"We build things in Python and keep going with more words about the role. ".repeat(6)}</main></body></html>`);
    state.pages.set("https://www.hellowork.com/fr-fr/emplois/2.html", jsonLd({ title: "Python Developer", hiringOrganization: { name: "Old Co" }, datePosted: new Date(now - 20 * 86_400_000).toISOString() }));
    state.pages.set("https://www.hellowork.com/fr-fr/emplois/3.html", jsonLd({ title: "Senior Python Developer", hiringOrganization: { name: "Acme" } }));
    state.pages.set("https://www.hellowork.com/fr-fr/emplois/4.html", "<html><body>Something else entirely</body></html>");
    state.pages.set("https://www.hellowork.com/fr-fr/emplois/5.html", jsonLd({ title: "Python Developer", hiringOrganization: { name: "Applied Co" } }));
    await db.application.create({ data: { title: "Applied", postingUrl: "https://www.hellowork.com/fr-fr/emplois/5.html" } });
    state.answer = {
      postings: [
        found("https://www.hellowork.com/fr-fr/emplois/1.html"),
        found("https://boards.greenhouse.io/acme/jobs/7", { board: "Bayt", workMode: "HYBRID" }),
        found("https://www.linkedin.com/jobs/view/1"),
        found("https://www.hellowork.com/fr-fr/emplois/2.html"),
        found("https://www.hellowork.com/fr-fr/emplois/3.html"),
        found("https://www.hellowork.com/fr-fr/emplois/4.html"),
        found("https://www.hellowork.com/fr-fr/emplois/5.html"),
        found("https://gone.example/job"),
      ],
      boards: [{ name: "HelloWork", status: "ok", note: "" }, { name: "Bayt", status: "blocked", note: "Cloudflare" }],
    };
    const result = await discoverPostingsJob.run({ keywords: "python developer", countries: ["fr"], maxAgeDays: 7, boards: ["HelloWork", "Bayt"] }, context);
    expect(result).toMatchObject({ reported: 8, kept: 2 });
    const search = await db.postingSearch.findUniqueOrThrow({ where: { id: result.searchId } });
    expect(search.source).toBe("AGENT");
    const postings = search.postings as Record<string, unknown>[];
    expect(postings).toEqual([
      expect.objectContaining({ source: "AGENT", title: "Développeur Python", company: "Acme SAS", workMode: "REMOTE", employmentType: "FULL_TIME", deadline: "2026-12-31", description: "Build things", via: "HelloWork", complete: true }),
      expect.objectContaining({ title: "Python Developer", company: "Acme", workMode: "HYBRID", postedAt: "2026-11-27T08:00:00.000Z", via: "Bayt" }),
    ]);
    expect(search.coverage).toEqual([
      { source: "AGENT", keywords: "HelloWork", loaded: 1 },
      { source: "AGENT", keywords: "Bayt", loaded: 1, error: "Blocked automated access: Cloudflare" },
    ]);
  });
});
