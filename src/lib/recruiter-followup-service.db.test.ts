import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestClient, resetDatabase } from "@/test/db";
import { demoProfile } from "@/lib/demo-profile";
import { findRecruiter, draftRecruiterFollowup, saveRecruiterFollowup } from "./recruiter-followup-service";
import { searchWeb } from "./web-search";
import { buildExport } from "./data-export";
import { importExport, parseExport } from "./data-import";
const db = createTestClient();
const complete = vi.fn(async () => ({ message: "Hello, I am interested in the Engineer role at Example. My experience includes the supported project described in my application.", blockedReason: null }));
vi.mock("@/lib/prisma", () => ({ get prisma() { return db; } }));
vi.mock("./web-search", () => ({ searchWeb: vi.fn() }));
vi.mock("@/lib/profile-data", () => ({ loadProfile: async () => demoProfile(), loadFactTexts: async () => [] }));
vi.mock("@/lib/ai", () => ({ getAiProvider: async () => ({ complete }) }));

beforeEach(async () => {
  await resetDatabase(db);
  complete.mockClear();
  vi.mocked(searchWeb).mockResolvedValue([{ title: "Jane Doe — Recruiter at Example", url: "https://de.linkedin.com/in/jane-doe?trk=search", description: "Recruiter at Example" }, { title: "Not a profile", url: "https://linkedin.com/company/example", description: "Company" }]);
});
afterAll(() => db.$disconnect());
const application = (type = "JOB") => db.application.create({ data: { applicationType: type, documentMode: "NATIVE", company: "Example", role: "Engineer", postingText: "Engineer at Example. Contact Jane Doe.", extracted: { recruiterName: "Jane Doe", externalJobId: "42" } } });

describe("persisted recruiter follow-up", () => {
  it("searches only for jobs, normalizes profile candidates and does not contact LinkedIn", async () => {
    const phd = await application("PHD");
    await expect(findRecruiter(phd.id)).rejects.toThrow(/job applications/);
    expect(searchWeb).not.toHaveBeenCalled();
    const job = await application();
    const found = await findRecruiter(job.id);
    expect(searchWeb).toHaveBeenCalledWith('site:linkedin.com/in/ "Example" "Jane Doe"');
    expect(found.candidates).toEqual([{ title: "Jane Doe — Recruiter at Example", url: "https://www.linkedin.com/in/jane-doe/", description: "Recruiter at Example" }]);
    expect(await db.browserRun.count()).toBe(0);
  });
  it("drafts with truthful submission context, preserves edits and rejects stale writes", async () => {
    const job = await application();
    const found = await findRecruiter(job.id);
    const generated = await draftRecruiterFollowup(job.id, found.revision, "https://www.linkedin.com/in/jane-doe/");
    expect(JSON.stringify(complete.mock.calls)).toContain('\\"submissionConfirmed\\":false');
    const saved = await saveRecruiterFollowup(job.id, generated.revision, generated.selectedUrl, "My edited message");
    await expect(saveRecruiterFollowup(job.id, generated.revision, "", "Stale overwrite")).rejects.toThrow(/changed elsewhere/);
    const refreshed = await findRecruiter(job.id);
    expect(refreshed.message).toBe("My edited message");
    expect(saved.selectedUrl).toBe(generated.selectedUrl);
    const parsed = parseExport(JSON.stringify(await buildExport(db)));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.data.recruiterFollowups[0].message).toBe("My edited message");
    await importExport(db, parsed.data);
    expect((await db.recruiterFollowup.findUniqueOrThrow({ where: { applicationId: job.id } })).message).toBe("My edited message");
  });
  it("rejects a profile URL that was not returned by the search", async () => {
    const job = await application();
    const found = await findRecruiter(job.id);
    await expect(draftRecruiterFollowup(job.id, found.revision, "https://linkedin.com/in/unverified/")).rejects.toThrow(/returned by this application/);
    expect(complete).not.toHaveBeenCalled();
  });
});
