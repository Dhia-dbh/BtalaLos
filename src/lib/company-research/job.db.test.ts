import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestClient, resetDatabase } from "@/test/db";

const db = createTestClient();
const state = vi.hoisted(() => ({ answer: null as unknown, prompts: [] as string[], started: [] as unknown[] }));
vi.mock("@/lib/prisma", () => ({ get prisma() { return db; } }));
vi.mock("@/lib/research/host", () => ({ hostResearch: async (_schema: unknown, prompt: string) => { state.prompts.push(prompt); return state.answer; } }));
vi.mock("@/lib/posting-fetch", () => ({ fetchHtml: async (url: string) => (url === "https://acme.io/team" ? { ok: true, html: "jane.doe@acme.io", url } : { ok: false, error: "404" }) }));
vi.mock("@/lib/startups/robots", () => ({ robotsAllowed: async () => true }));
vi.mock("@/lib/jobs/runner", async (original) => ({
  ...(await original<typeof import("@/lib/jobs/runner")>()),
  startJob: async (_definition: unknown, input: unknown) => { state.started.push(input); return "job-1"; },
  getJob: async () => ({ id: "job-1", status: "RUNNING" }),
}));

import { saveSettings } from "@/lib/settings-data";
import { applyStatusChange } from "@/lib/status-changes";

import { queueCompanyResearch, researchCompanyJob, tickCompanyResearch } from "./job";

const context = { id: "job-1", step: async () => {}, signal: new AbortController().signal };
const answer = {
  website: "https://acme.io",
  brief: { summary: "Acme builds tools.", products: ["Tools"], teams: ["Platform"], stack: ["TypeScript"], values: [], sources: ["https://acme.io/about"] },
  people: [
    { name: "Jane Doe", title: "Recruiter", role: "RECRUITER", email: "jane.doe@acme.io", emailSource: "https://acme.io/team", linkedin: "https://www.linkedin.com/in/janedoe", linkedinSource: null, github: null },
    { name: "Sam Roe", title: "CTO", role: "CEO", email: null, emailSource: null, linkedin: null, linkedinSource: null, github: null },
  ],
  publishedEmails: [],
};

beforeEach(async () => {
  await resetDatabase(db);
  state.prompts = [];
  state.started = [];
  state.answer = answer;
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
});
afterAll(() => db.$disconnect());

describe("company research", () => {
  it("is queued once, when an application is first sent, while the setting is on", async () => {
    const sent = await db.application.create({ data: { title: "A", company: "Acme" } });
    await applyStatusChange(db, sent.id, "SENT");
    expect(await db.companyResearch.findUnique({ where: { applicationId: sent.id } })).toMatchObject({ status: "QUEUED" });
    await db.companyResearch.update({ where: { applicationId: sent.id }, data: { status: "READY" } });
    await applyStatusChange(db, sent.id, "INTERVIEW");
    expect(await db.companyResearch.findUnique({ where: { applicationId: sent.id } })).toMatchObject({ status: "READY" });

    await saveSettings({ researchAfterApplying: false });
    const other = await db.application.create({ data: { title: "B", company: "Beta" } });
    await applyStatusChange(db, other.id, "SENT");
    expect(await db.companyResearch.findUnique({ where: { applicationId: other.id } })).toBeNull();
    await queueCompanyResearch(other.id, { requested: true });
    expect(await db.companyResearch.findUnique({ where: { applicationId: other.id } })).toMatchObject({ status: "QUEUED" });
  });

  it("starts one research at a time, the oldest first", async () => {
    const [a, b] = await Promise.all(["A", "B"].map((title) => db.application.create({ data: { title } })));
    await queueCompanyResearch(a.id, { requested: true });
    await queueCompanyResearch(b.id, { requested: true });
    await tickCompanyResearch();
    await tickCompanyResearch();
    expect(state.started).toEqual([{ applicationId: a.id }]);
    expect(await db.companyResearch.findUnique({ where: { applicationId: a.id } })).toMatchObject({ status: "RUNNING", jobId: "job-1" });
  });

  it("keeps what it could check, never sends the applicant, and keeps the user's icon choice on a new research", async () => {
    await db.profileField.create({ data: { key: "email", value: "me@example.org" } });
    const application = await db.application.create({ data: { title: "Engineer", company: "Acme", role: "Engineer", postingText: "Join Acme." } });
    await queueCompanyResearch(application.id, { requested: true });
    await researchCompanyJob.run({ applicationId: application.id }, context);
    const research = await db.companyResearch.findUniqueOrThrow({ where: { applicationId: application.id }, include: { contacts: { orderBy: { value: "asc" } } } });
    expect(research).toMatchObject({ status: "READY", domain: "acme.io", website: "https://acme.io" });
    expect(research.contacts.map(({ name, channel, value, check }) => ({ name, channel, value, check }))).toEqual([
      { name: "Jane Doe", channel: "LINKEDIN", value: "https://www.linkedin.com/in/janedoe/", check: "CITED" },
      { name: "Jane Doe", channel: "EMAIL", value: "jane.doe@acme.io", check: "VERIFIED" },
      { name: "Sam Roe", channel: "EMAIL", value: "sam.roe@acme.io", check: "GUESSED" },
    ]);
    expect(state.prompts[0]).toContain("EMPLOYER: Acme");
    expect(state.prompts[0]).not.toContain("me@example.org");

    await db.companyContact.updateMany({ where: { value: "jane.doe@acme.io" }, data: { selected: true } });
    await researchCompanyJob.run({ applicationId: application.id }, context);
    expect(await db.companyContact.findFirstOrThrow({ where: { value: "jane.doe@acme.io" } })).toMatchObject({ selected: true });
  });

  it("marks the research failed when the agent stops", async () => {
    const application = await db.application.create({ data: { title: "Engineer" } });
    await queueCompanyResearch(application.id, { requested: true });
    state.answer = { nonsense: true };
    await expect(researchCompanyJob.run({ applicationId: application.id }, context)).rejects.toThrow();
    expect(await db.companyResearch.findUniqueOrThrow({ where: { applicationId: application.id } })).toMatchObject({ status: "FAILED" });
  });
});
