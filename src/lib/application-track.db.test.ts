import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestClient, resetDatabase } from "@/test/db";

import { createTrackedApplication, type TrackInput } from "./application-track";

const db = createTestClient();
vi.mock("@/lib/prisma", () => ({ get prisma() { return db; } }));

beforeEach(() => resetDatabase(db));
afterAll(() => db.$disconnect());

const base: TrackInput = {
  applicationType: "JOB",
  details: { title: "", company: "Ledgerly", role: "Product Designer", location: "Amsterdam", mode: "", salary: "", deadline: "2026-12-01" },
  postingUrl: "https://ledgerly.example/jobs/1",
  postingText: "Ledgerly is hiring.",
  readJobId: null,
  postingId: null,
  submission: { channel: "PORTAL", url: "https://ledgerly.example/apply", account: "jane@example.com" },
  applied: false,
};

const extracted = {
  title: "Product Designer", company: "Ledgerly", role: "Product Designer", location: "Amsterdam", mode: null, salary: null, deadline: null,
  requirements: [], language: "English", asksForReferences: false,
};

describe("createTrackedApplication", () => {
  it("tracks a draft without documents, with its submission", async () => {
    const id = await createTrackedApplication(base);
    const application = await db.application.findUniqueOrThrow({ where: { id }, include: { documents: true, events: true } });
    expect(application).toMatchObject({
      title: "Product Designer · Ledgerly",
      status: "DRAFT",
      sentAt: null,
      postingUrl: "https://ledgerly.example/jobs/1",
      submission: base.submission,
      extracted: null,
    });
    expect(application.deadline?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(application.documents).toEqual([]);
    expect(application.events).toEqual([]);
  });

  it("records an application already submitted as sent", async () => {
    const id = await createTrackedApplication({ ...base, applied: true });
    const application = await db.application.findUniqueOrThrow({ where: { id }, include: { events: true } });
    expect(application.status).toBe("SENT");
    expect(application.sentAt).not.toBeNull();
    expect(application.events).toHaveLength(1);
  });

  it("keeps the AI's reading, claims it once and links the Find jobs posting", async () => {
    const job = await db.job.create({ data: { type: "read-posting", status: "DONE", input: { posting: "Ledgerly is hiring." }, result: { extracted, extractedWith: "extract-posting@1", match: { items: [] }, matchedWith: "match@1" } } });
    const posting = await db.posting.create({ data: { source: "ADZUNA", externalId: "1", title: "Product Designer", company: "Ledgerly", url: "https://ledgerly.example/jobs/1" } });
    const input = { ...base, readJobId: job.id, postingId: posting.id };
    const id = await createTrackedApplication(input);
    expect(await createTrackedApplication(input)).toBe(id);
    expect(await db.application.count()).toBe(1);
    expect(await db.application.findUniqueOrThrow({ where: { id } })).toMatchObject({ extracted, extractedWith: "extract-posting@1", language: "English" });
    expect(await db.job.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ key: `application:${id}`, applicationId: id });
    expect((await db.posting.findUniqueOrThrow({ where: { id: posting.id } })).applicationId).toBe(id);
  });

  it("refuses a reading that isn't finished", async () => {
    const job = await db.job.create({ data: { type: "read-posting", status: "RUNNING", input: { posting: "x" } } });
    await expect(createTrackedApplication({ ...base, readJobId: job.id })).rejects.toThrow(/no longer available/);
  });
});
