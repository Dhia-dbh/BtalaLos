import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestClient, resetDatabase } from "@/test/db";

import { createTrackedApplication } from "./application-track";
import { detectedSubmissionSchema, recordDetectedSubmission } from "./tracker-submissions";

const db = createTestClient();
vi.mock("@/lib/prisma", () => ({ get prisma() { return db; } }));

beforeEach(() => resetDatabase(db));
afterAll(() => db.$disconnect());

const report = (overrides: Record<string, unknown> = {}) => detectedSubmissionSchema.parse({
  urls: ["https://boards.greenhouse.io/ledgerly/jobs/42?gh_src=abc", "https://boards.greenhouse.io/ledgerly/jobs/42/apply"],
  pageUrl: "https://boards.greenhouse.io/ledgerly/jobs/42/confirmation",
  title: "Product Designer at Ledgerly",
  company: "Ledgerly",
  role: "Product Designer",
  evidence: "Thank you for applying to Ledgerly.",
  ...overrides,
});

const draft = (overrides: Partial<Parameters<typeof createTrackedApplication>[0]> = {}) => createTrackedApplication({
  applicationType: "JOB",
  details: { title: "", company: "Ledgerly", role: "Product Designer", location: "", mode: "", salary: "", deadline: "" },
  postingUrl: "https://boards.greenhouse.io/ledgerly/jobs/42",
  postingText: "",
  readJobId: null,
  postingId: null,
  submission: { channel: "PORTAL", url: "", account: "" },
  applied: false,
  ...overrides,
});

describe("detectedSubmissionSchema", () => {
  it("needs confirmation text unless the submission was recorded by hand", () => {
    expect(() => report({ evidence: "Please complete the form." })).toThrow(/does not confirm/);
    expect(report({ evidence: "", manual: true }).manual).toBe(true);
    expect(() => report({ urls: ["javascript:alert(1)"] })).toThrow();
  });
});

describe("recordDetectedSubmission", () => {
  it("moves a draft with the same posting link to Sent and records the portal", async () => {
    const id = await draft();
    expect(await recordDetectedSubmission(report())).toEqual({ applicationId: id, created: false, changed: true });
    const application = await db.application.findUniqueOrThrow({ where: { id }, include: { events: true } });
    expect(application.status).toBe("SENT");
    expect(application.submission).toEqual({ channel: "PORTAL", url: "https://boards.greenhouse.io/ledgerly/jobs/42/apply", account: "" });
    expect(application.events).toHaveLength(1);
  });

  it("does nothing more when the same submission is reported again", async () => {
    const first = await recordDetectedSubmission(report());
    expect(first.created).toBe(true);
    expect(await recordDetectedSubmission(report())).toEqual({ applicationId: first.applicationId, created: false, changed: false });
    expect(await db.application.count()).toBe(1);
  });

  it("matches the saved portal link and keeps it", async () => {
    const id = await draft({ postingUrl: "https://jobs.example/ledgerly-designer", submission: { channel: "PORTAL", url: "https://boards.greenhouse.io/ledgerly/jobs/42/apply", account: "me@example.com" } });
    expect(await recordDetectedSubmission(report())).toMatchObject({ applicationId: id, changed: true });
    expect((await db.application.findUniqueOrThrow({ where: { id } })).submission).toMatchObject({ account: "me@example.com" });
  });

  it("matches a draft for the same company and role when no link matches", async () => {
    const id = await draft({ postingUrl: "https://linkedin.example/jobs/view/1" });
    expect(await recordDetectedSubmission(report({ company: "ledgerly ", role: "product designer" }))).toMatchObject({ applicationId: id, created: false });
  });

  it("leaves a later stage alone and does not match archived applications", async () => {
    const id = await draft();
    await db.application.update({ where: { id }, data: { status: "INTERVIEW", submission: { channel: "PORTAL", url: "https://x.example/", account: "" } } });
    expect(await recordDetectedSubmission(report())).toEqual({ applicationId: id, created: false, changed: false });
    expect((await db.application.findUniqueOrThrow({ where: { id } })).status).toBe("INTERVIEW");
    await db.application.update({ where: { id }, data: { archivedAt: new Date() } });
    expect((await recordDetectedSubmission(report())).created).toBe(true);
  });

  it("records an unmatched submission as a new Sent application", async () => {
    const { applicationId, created } = await recordDetectedSubmission(report({ company: "Northwind", role: "Analyst", title: "", urls: ["https://northwind.example/careers/7"] }));
    expect(created).toBe(true);
    expect(await db.application.findUniqueOrThrow({ where: { id: applicationId } })).toMatchObject({
      status: "SENT", title: "Analyst · Northwind", company: "Northwind", role: "Analyst", postingUrl: "https://northwind.example/careers/7", applicationType: "JOB",
    });
  });

  it("starts from a posting opened in Chrome from Find jobs, and links it", async () => {
    const posting = await db.posting.create({ data: { source: "JSEARCH", externalId: "p1", title: "Data Engineer", company: "Northwind GmbH", place: "Berlin", url: "https://northwind.example/careers/7?utm_source=jsearch", description: "Build pipelines.", complete: true, openedAt: new Date() } });
    const { applicationId } = await recordDetectedSubmission(report({ company: "Northwind", role: "", title: "", urls: ["https://northwind.example/careers/7"] }));
    expect(await db.application.findUniqueOrThrow({ where: { id: applicationId } })).toMatchObject({
      status: "SENT", company: "Northwind GmbH", role: "Data Engineer", location: "Berlin", postingText: "Build pipelines.", postingUrl: posting.url,
    });
    expect((await db.posting.findUniqueOrThrow({ where: { id: posting.id } })).applicationId).toBe(applicationId);
  });
});
