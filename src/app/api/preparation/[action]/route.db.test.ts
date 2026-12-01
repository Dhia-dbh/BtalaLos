import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createTestClient, resetDatabase } from "@/test/db";
import { getSession } from "@/lib/auth/session";
import { workerOperation } from "@/lib/preparation/worker";
import { EMPTY_PROJECT } from "@/lib/preparation/types";
import { loadDocumentMode, loadProject } from "@/lib/preparation/data";
import { saveBytes } from "@/lib/preparation/storage";
import { GET, POST } from "./route";

const db = createTestClient();
vi.mock("@/lib/prisma", () => ({
  get prisma() {
    return db;
  },
}));
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/ai/config", async (original) => ({ ...(await original<typeof import("@/lib/ai/config")>()), isAiConfigured: vi.fn(async () => true) }));
vi.mock("@/lib/ai", async (original) => ({ ...(await original<typeof import("@/lib/ai")>()), getAiProvider: vi.fn(async () => ({})) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/jobs/runner", () => ({
  defineJob: <T>(value: T) => value,
  startJob: vi.fn(async () => "job1"),
  cancelJob: vi.fn(),
  findUnfinishedJobs: vi.fn(async () => []),
}));
vi.mock("@/lib/preparation/worker", async (original) => ({
  ...(await original<typeof import("@/lib/preparation/worker")>()),
  workerOperation: vi.fn(async () => ({
    commit: "a".repeat(40),
    files: { "cv.tex": "CV", "letter.tex": "Letter" },
    pages: 1,
  })),
}));
let directory: string;
const project = {
  ...EMPTY_PROJECT,
  repository: "/allowed/repository",
  cvPath: "cv.tex",
  letterPath: "letter.tex",
  editablePaths: ["cv.tex", "letter.tex"],
  model: "fixture",
};
function request(
  action: string,
  input: unknown,
  origin = "http://localhost:3000",
) {
  return POST(
    new NextRequest(`http://localhost:3000/api/preparation/${action}`, {
      method: "POST",
      headers: {
        origin,
        host: "localhost:3000",
        "content-type": "application/json",
      },
      body: JSON.stringify(input),
    }),
    { params: Promise.resolve({ action }) },
  );
}
beforeEach(async () => {
  await resetDatabase(db);
  vi.clearAllMocks();
  directory = await mkdtemp(path.join(tmpdir(), "dossier-preparation-route-"));
  vi.stubEnv("DOSSIER_DATA_DIR", directory);
  vi.stubEnv(
    "DOSSIER_PASSWORD",
    "argon2id:m=19456,t=2,p=1:wk-0a22NLDwpNVDMxLY9rw:x4bAXEh9EtlaTIqLiHwF_omyDOpcPtwPrV0_SJx_y2c",
  );
  vi.stubEnv("DOSSIER_SECRET", "test-secret-test-secret-test-secret");
  vi.mocked(getSession).mockResolvedValue({
    persistent: false,
    issuedAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
  });
});
afterAll(async () => {
  await db.$disconnect();
  vi.unstubAllEnvs();
});

it("requires an owner session and refuses cross-site mutations", async () => {
  expect(
    (await request("config", project, "https://untrusted.example")).status,
  ).toBe(403);
  vi.mocked(getSession).mockResolvedValueOnce(null);
  expect((await request("config", project)).status).toBe(401);
  expect(workerOperation).not.toHaveBeenCalled();
});
it("persists the document mode and rejects unknown modes", async () => {
  expect(await loadDocumentMode()).toBe("NATIVE");
  expect(
    (await request("document-mode", { documentMode: "LATEX" })).status,
  ).toBe(200);
  expect(await loadDocumentMode()).toBe("LATEX");
  expect(revalidatePath).toHaveBeenCalledWith("/resume");
  expect(
    (await request("document-mode", { documentMode: "OTHER" })).status,
  ).toBe(422);
  expect(await loadDocumentMode()).toBe("LATEX");
  expect(
    (await request("document-mode", { documentMode: "NATIVE" })).status,
  ).toBe(200);
  expect(await loadDocumentMode()).toBe("NATIVE");
  expect(workerOperation).not.toHaveBeenCalled();
});
it("routes folder browsing and source discovery to the authenticated worker", async () => {
  expect(
    (await request("directories", { directory: "/some/folder" })).status,
  ).toBe(200);
  expect(workerOperation).toHaveBeenLastCalledWith(expect.any(String), {
    kind: "directories",
    directory: "/some/folder",
  });
  expect(
    (await request("repository", { repository: "/another/repository" })).status,
  ).toBe(200);
  expect(workerOperation).toHaveBeenLastCalledWith(expect.any(String), {
    kind: "repository",
    repository: "/another/repository",
  });
  expect((await request("repository", { repository: "" })).status).toBe(422);
  vi.mocked(getSession).mockResolvedValueOnce(null);
  expect((await request("directories", {})).status).toBe(401);
});
it("validates project paths through the worker and stores the selected CLI settings", async () => {
  const updated = { ...project, model: "updated-model", effort: "high" as const };
  expect((await request("config", project)).status).toBe(200);
  expect(revalidatePath).toHaveBeenCalledWith("/resume");
  expect(workerOperation).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({
      kind: "inspect",
      repository: project.repository,
    }),
  );
  expect(
    JSON.parse(
      (await db.setting.findUniqueOrThrow({ where: { key: "latexProject" } }))
        .value,
    ),
  ).toEqual(project);
  expect((await request("config", updated)).status).toBe(200);
  expect(await loadProject()).toEqual(updated);
  for (const page of ["/settings", "/new", "/new/latex"])
    expect(revalidatePath).toHaveBeenCalledWith(page);

  expect(
    (await request("config", { ...project, editablePaths: [] })).status,
  ).toBe(422);
});
it("validates profile order, preserves versions, and blocks deletion of documents in use", async () => {
  const document = await db.supportingDocument.create({
    data: {
      name: "Diploma",
      versions: {
        create: { version: 1, path: "abc.pdf", checksum: "a", pages: 1 },
      },
    },
  });
  expect(
    (
      await request("profile", {
        name: "PhD",
        items: [{ role: "cv" }, { role: "cv" }],
      })
    ).status,
  ).toBe(422);
  expect(
    (
      await request("profile", {
        name: "PhD",
        items: [
          { role: "cv" },
          { role: "letter" },
          { role: "supporting", documentId: document.id },
        ],
      })
    ).status,
  ).toBe(200);
  const profile = await db.applicationProfile.findFirstOrThrow();
  expect((await request("delete-document", { id: document.id })).status).toBe(
    422,
  );
  expect(
    (
      await request("profile", {
        id: profile.id,
        version: 100,
        name: "PhD",
        items: [{ role: "cv" }, { role: "letter" }],
      })
    ).status,
  ).toBe(422);
  expect(
    (
      await request("profile", {
        id: profile.id,
        version: 1,
        name: "PhD",
        items: [{ role: "letter" }, { role: "cv" }],
      })
    ).status,
  ).toBe(200);
  expect((await request("delete-document", { id: document.id })).status).toBe(
    200,
  );
  expect(
    (
      await db.supportingDocument.findUniqueOrThrow({
        where: { id: document.id },
      })
    ).deletedAt,
  ).not.toBeNull();
  expect((await request("delete-profile", { id: profile.id })).status).toBe(
    200,
  );
});
it("saves the posting before queueing and retains a visible configuration failure", async () => {
  const profile = await db.applicationProfile.create({
    data: { name: "PhD", items: [{ role: "cv" }, { role: "letter" }] },
  });
  const result = await request("create", {
    baseRule: "PHD",
    posting: "Original posting data",
    profileId: profile.id,
    instructions: "",
  });
  expect(result.status).toBe(200);
  const { id } = await result.json();
  expect(
    (await db.application.findUniqueOrThrow({ where: { id } })).postingText,
  ).toBe("Original posting data");
  expect(
    (await db.preparationRun.findFirstOrThrow({ where: { applicationId: id } }))
      .status,
  ).toBe("FAILED");
});
it("returns sanitized progress, records metadata overrides, and supports explicit retry and cancellation", async () => {
  const profile = await db.applicationProfile.create({
    data: { name: "PhD", items: [{ role: "cv" }, { role: "letter" }] },
  });
  const application = await db.application.create({
    data: {
      documentMode: "LATEX",
      packageProfileId: profile.id,
      postingText: "Original data",
    },
  });
  expect(
    (
      await request("metadata", {
        applicationId: application.id,
        company: "Correct company",
        role: "Researcher",
        deadline: "2026-12-31",
        recruiterEmail: "",
        postingText: "Corrected posting",
      })
    ).status,
  ).toBe(200);
  const run = await db.preparationRun.create({
    data: {
      applicationId: application.id,
      kind: "prepare",
      status: "FAILED",
      snapshot: { items: [], private: "not returned" },
      steps: [
        {
          name: "Compile CV",
          status: "FAILED",
          attempts: [],
          result: { private: true },
        },
      ],
    },
  });
  const response = await GET(
    new NextRequest(
      `http://localhost:3000/api/preparation/application?applicationId=${application.id}`,
    ),
    { params: Promise.resolve({ action: "application" }) },
  );
  const data = await response.json();
  expect(data.preparations[0]).not.toHaveProperty("snapshot");
  expect(data.preparations[0].steps[0]).not.toHaveProperty("result");
  expect((await request("retry", { runId: run.id })).status).toBe(200);
  expect(
    (
      await request("metadata", {
        applicationId: application.id,
        company: "Changed",
        role: "Researcher",
        deadline: "",
        recruiterEmail: "",
        postingText: "data",
      })
    ).status,
  ).toBe(422);
  expect((await request("cancel", { runId: run.id })).status).toBe(200);
  expect(
    (await db.preparationRun.findUniqueOrThrow({ where: { id: run.id } }))
      .activeKey,
  ).toBeNull();
});
it("exports the verified merged package for the folder action and keeps the filename", async () => {
  const application = await db.application.create({
    data: { documentMode: "LATEX" },
  });
  const run = await db.preparationRun.create({
    data: {
      applicationId: application.id,
      kind: "prepare",
      status: "READY",
      snapshot: {},
    },
  });
  await db.applicationArtifact.create({
    data: {
      applicationId: application.id,
      runId: run.id,
      role: "package",
      version: 1,
      pages: 2,
      manifest: { fileName: "BenHamouda_Dhia.pdf" },
      ...(await saveBytes(Buffer.from("%PDF-example"))),
    },
  });
  expect(
    (await request("reveal", { applicationId: application.id })).status,
  ).toBe(200);
  expect(workerOperation).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({
      kind: "reveal",
      folder: `dossier-${application.id}`,
      fileName: "BenHamouda_Dhia.pdf",
    }),
  );
  await rm(directory, { recursive: true, force: true });
});

it("saves and clears an application email override without launching preparation", async () => {
  const application = await db.application.create({ data: {} });
  expect((await request("email-policy", { applicationId: application.id, emailDraftMode: "DISABLE" })).status).toBe(200);
  expect((await db.application.findUniqueOrThrow({ where: { id: application.id } })).emailDraftMode).toBe("DISABLE");
  expect((await request("email-policy", { applicationId: application.id, emailDraftMode: null })).status).toBe(200);
  expect((await db.application.findUniqueOrThrow({ where: { id: application.id } })).emailDraftMode).toBeNull();
  expect(await db.preparationRun.count()).toBe(0);
});

it("saves overview columns and structured native overrides without changing document mode", async () => {
  const application = await db.application.create({ data: { documentMode: "NATIVE", extracted: { asksForReferences: false } } });
  const requirements = [{ text: "Python", kind: "skill", skill: "Python", years: null, language: null }];
  const response = await request("overview", { applicationId: application.id, values: { title: "Researcher", company: "Institute", role: "Researcher", location: "Tunis", mode: "Remote", salary: "", language: "English", deadline: "2026-12-01", postingUrl: "https://example.org/job", postingText: "Description", externalJobId: "W2935", requirements, asksForReferences: false } });
  expect(response.status).toBe(200);
  const saved = await db.application.findUniqueOrThrow({ where: { id: application.id } });
  expect(saved).toMatchObject({ company: "Institute", documentMode: "NATIVE", postingUrl: "https://example.org/job" });
  expect(saved.extracted).toMatchObject({ externalJobId: "W2935", requirements, manualMetadata: { externalJobId: "W2935" } });
  expect((await request("overview", { applicationId: application.id, values: { postingUrl: "javascript:bad" } })).status).toBe(422);
});

it("persists an explicit CLI assessment and rejects applications without extracted requirements", async () => {
  await request("config", project);
  const application = await db.application.create({ data: { documentMode: "LATEX", extracted: { requirements: ["Rust"] } } });
  vi.mocked(workerOperation).mockResolvedValueOnce({ matches: [{ requirement: 0, skill: null, language: null, kind: "skill", years: null }] });
  expect((await request("match", { applicationId: application.id })).status).toBe(200);
  expect((await db.application.findUniqueOrThrow({ where: { id: application.id } })).match).toMatchObject({ items: [expect.objectContaining({ requirement: "Rust", result: "gap" })] });
  const empty = await db.application.create({ data: {} });
  expect((await request("match", { applicationId: empty.id })).status).toBe(422);
});

it("saves form answers for every application type and keeps them through export/import", async () => {
  const application = await db.application.create({ data: { applicationType: "JOB" } });
  const answers = [{ id: "q1", question: "Why us?", answer: "Relevant work." }];
  expect((await request("form-answers", { applicationId: application.id, answers })).status).toBe(200);
  expect((await db.application.findUniqueOrThrow({ where: { id: application.id } })).formAnswers).toEqual(answers);
  const phd = await db.application.create({ data: {} });
  expect((await request("form-answers", { applicationId: phd.id, answers })).status).toBe(200);
  const { buildExport } = await import("@/lib/data-export");
  const exported = await buildExport(db);
  expect(exported.applications.find((entry) => entry.id === application.id)).toMatchObject({ applicationType: "JOB", formAnswers: answers });
  const { importExport } = await import("@/lib/data-import");
  await importExport(db, exported);
  expect(await db.application.findUniqueOrThrow({ where: { id: application.id } })).toMatchObject({ applicationType: "JOB", formAnswers: answers });
});

it("persists the chosen kind of application and its type before starting preparation", async () => {
  const profile = await db.applicationProfile.create({ data: { name: "Job", items: [{ role: "cv" }, { role: "letter" }] } });
  expect((await request("create", { profileId: profile.id, posting: "Job posting", instructions: "" })).status).toBe(422);
  const response = await request("create", { baseRule: "EU_ONSITE", profileId: profile.id, posting: "Job posting", instructions: "" });
  expect(response.status).toBe(200);
  const { id } = await response.json();
  expect(await db.application.findUniqueOrThrow({ where: { id } })).toMatchObject({ applicationType: "JOB", baseRule: "EU_ONSITE" });
});

it("saves how an application was submitted and keeps it through export/import", async () => {
  const application = await db.application.create({ data: { applicationType: "JOB" } });
  const submission = { channel: "PORTAL", url: "https://jobs.example.com/apply", account: "me@example.com" };
  expect((await request("submission", { applicationId: application.id, submission })).status).toBe(200);
  expect((await request("submission", { applicationId: application.id, submission: { ...submission, url: "ftp://x" } })).status).toBe(422);
  const { buildExport } = await import("@/lib/data-export");
  const exported = await buildExport(db);
  expect(exported.applications[0].submission).toEqual(submission);
  const { importExport } = await import("@/lib/data-import");
  await importExport(db, exported);
  expect((await db.application.findUniqueOrThrow({ where: { id: application.id } })).submission).toEqual(submission);
});

it("saves standard answers, replacing one with the same question", async () => {
  expect((await request("save-to-library", { question: "Notice period?", answer: "One month." })).status).toBe(200);
  expect((await request("save-to-library", { question: " notice PERIOD? ", answer: "Three months." })).status).toBe(200);
  expect((await request("save-to-library", { question: "Why us?", answer: "Your mission." })).status).toBe(200);
  const { loadSettings } = await import("@/lib/settings-data");
  expect((await loadSettings()).answerLibrary).toEqual([
    { id: expect.any(String), question: "Notice period?", answer: "Three months." },
    { id: expect.any(String), question: "Why us?", answer: "Your mission." },
  ]);
});

it("writes documents for a tracked native application only when it has a posting", async () => {
  const empty = await db.application.create({ data: { documentMode: "NATIVE" } });
  expect(await (await request("write-documents", { applicationId: empty.id })).json()).toEqual({ error: "Add the posting's text in Overview before writing documents." });
  const latex = await db.application.create({ data: { documentMode: "LATEX", postingText: "Posting" } });
  expect((await request("write-documents", { applicationId: latex.id })).status).toBe(422);
  const tracked = await db.application.create({ data: { documentMode: "NATIVE", postingText: "Posting" } });
  const response = await request("write-documents", { applicationId: tracked.id });
  expect(await response.json()).toEqual({ jobId: "job1" });
});
