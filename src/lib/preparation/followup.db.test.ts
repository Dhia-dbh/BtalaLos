import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { saveSettings } from "@/lib/settings-data";
import { createTestClient, resetDatabase } from "@/test/db";

import { createWorker } from "../../../scripts/application-worker.mjs";
import { command } from "../../../scripts/application-worker/tools.mjs";

import { followupLetterView, queueFollowupLetter } from "./followup";
import { DEFAULT_FOLLOWUP_TEMPLATES } from "./followup-template";
import type { Step } from "./types";

const db = createTestClient();
vi.mock("@/lib/prisma", () => ({ get prisma() { return db; } }));

const tex = (body: string) => `\\documentclass{article}\n\\begin{document}${body}\\end{document}\n`;
let root: string, repo: string;
let worker: Awaited<ReturnType<typeof createWorker>>;
const git = (...args: string[]) => command("git", ["-C", repo, ...args]);

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "dossier-followup-letter-"));
  repo = path.join(root, "repository");
  vi.stubEnv("DOSSIER_DATA_DIR", path.join(root, "appdata"));
  vi.stubEnv("DOSSIER_PASSWORD", "argon2id:m=19456,t=2,p=1:wk-0a22NLDwpNVDMxLY9rw:x4bAXEh9EtlaTIqLiHwF_omyDOpcPtwPrV0_SJx_y2c");
  vi.stubEnv("DOSSIER_SECRET", "test-secret-test-secret-test-secret");
  process.env.DOSSIER_WORKER_TOKEN = "test".repeat(12);
  await command("git", ["init", "--initial-branch=master", repo]);
  await git("config", "user.name", "Test");
  await git("config", "user.email", "test@example.org");
  await writeFile(path.join(repo, "cv.tex"), tex("CV"));
  await writeFile(path.join(repo, "letter.tex"), tex("The letter that was sent."));
  await git("add", ".");
  await git("commit", "-qm", "Base");
  for (const [branch, body] of [["base/jobs-eu", "EU base letter."], ["base/jobs", "Remote base letter."]]) {
    await git("checkout", "-q", "-b", branch, "master");
    await writeFile(path.join(repo, "letter.tex"), tex(body));
    await git("commit", "-qam", branch);
  }
  await git("checkout", "-q", "master");
  const agent = path.resolve("scripts/application-worker/fixtures/agent.mjs");
  worker = await createWorker({ repository: repo, data: path.join(root, "worker"), exports: path.join(root, "exports"), token: process.env.DOSSIER_WORKER_TOKEN, codex: agent, claude: agent });
  await new Promise<void>((resolve) => worker.server.listen(0, "127.0.0.1", resolve));
  const address = worker.server.address();
  if (!address || typeof address === "string") throw new Error("No worker address");
  process.env.DOSSIER_WORKER_URL = `http://127.0.0.1:${address.port}`;
}, 20_000);
beforeEach(async () => {
  await resetDatabase(db);
  await db.setting.create({
    data: {
      key: "latexProject",
      value: JSON.stringify({ repository: repo, baseRef: "HEAD", cvPath: "cv.tex", letterPath: "letter.tex", editablePaths: ["cv.tex", "letter.tex"], provider: "codex", model: "fixture", effort: "medium", engine: "pdflatex", contextDocumentIds: [], fileName: "BenHamouda_Dhia.pdf" }),
    },
  });
  await saveSettings({ followupTemplates: DEFAULT_FOLLOWUP_TEMPLATES.map((template) => ({ ...template, letterPath: "letter.tex" })) });
});
afterAll(async () => {
  await worker?.close();
  await db.$disconnect();
  await rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

async function application(location: string, mode: string) {
  return db.application.create({
    data: {
      applicationType: "JOB", documentMode: "LATEX", title: "Data engineer · Acme", company: "Acme", role: "Data engineer", location, mode, postingText: "Data engineer at Acme.", status: "SENT", sentAt: new Date(),
      companyResearch: { create: { status: "READY", brief: { summary: "Acme builds a Kafka platform for payments.", products: [], teams: [], stack: ["Kafka"], values: [], sources: [] } } },
    },
  });
}
async function finished(id: string) {
  await vi.waitFor(async () => expect(["READY", "FAILED", "CANCELLED"]).toContain((await db.preparationRun.findUniqueOrThrow({ where: { id } })).status), { timeout: 40_000, interval: 200 });
  return db.preparationRun.findUniqueOrThrow({ where: { id } });
}
const prompts = (run: { steps: unknown }) => (run.steps as Step[]).flatMap((step) => (step.request ? [step.request.prompt] : []));
const worktreeGone = async (id: string) => expect(stat(path.join(root, "worker", "worktrees", `${id}-followup`))).rejects.toThrow(/ENOENT/);

describe("follow-up letter in the LaTeX project", () => {
  it("writes version 1 from the rule's base branch, refines version 2 on the same branch, and leaves the sent letter alone", async () => {
    const { id } = await application("Hannover, Germany", "On-site");
    expect(await followupLetterView(id)).toMatchObject({ versions: [], run: null, base: { baseRef: "base/jobs-eu", letterPath: "letter.tex" } });

    const first = await finished(await queueFollowupLetter(id));
    expect(first).toMatchObject({ kind: "followup-letter", status: "READY", error: null, activeKey: null });
    expect(prompts(first)[0]).toContain("ABOUT THE EMPLOYER:\nAcme builds a Kafka platform for payments.");
    expect(prompts(first)[0]).toContain("Write this employer's follow-up letter from it.");
    expect(prompts(first)[0]).toContain("EU base letter.");
    const branch = `dossier-${id}-followup`;
    expect(await git("log", "-1", "--format=%s %P", branch)).toBe(`Follow-up letter v1 ${await git("rev-parse", "base/jobs-eu")}`);
    await worktreeGone(id);

    const second = await finished(await queueFollowupLetter(id, { instructions: "Mention the payments team." }));
    expect(second.status).toBe("READY");
    expect(prompts(second)[0]).toContain("already written for this employer");
    expect(prompts(second)[0]).toContain("Mention the payments team.");
    expect(prompts(second)[0]).toContain("EU base letter. Written for this employer.");
    const v1 = await git("rev-parse", `${branch}^`);
    expect(await git("log", "-1", "--format=%s", branch)).toBe("Follow-up letter v2");
    expect(await git("log", "-1", "--format=%s", v1)).toBe("Follow-up letter v1");
    await worktreeGone(id);

    const view = await followupLetterView(id);
    expect(view.versions.map((file) => [file.version, file.commit, file.pages])).toEqual([[2, await git("rev-parse", branch), 1], [1, v1, 1]]);
    expect(view.run).toEqual({ status: "READY", error: null });
    expect(await db.applicationArtifact.count({ where: { applicationId: id, role: { not: "followup-letter" } } })).toBe(0);
    expect(await git("show", "master:letter.tex")).toBe(tex("The letter that was sent.").trim());
    expect(await git("branch", "--show-current")).toBe("master");
  }, 60_000);

  it("asks for a branch when no rule decides, takes only configured ones, and keeps the first version's base", async () => {
    const { id } = await application("Munich", "Full-time; remote-work options");
    expect((await followupLetterView(id)).base).toBeNull();
    expect((await followupLetterView(id)).branches).toEqual(["base/phd", "base/jobs-tn", "base/jobs", "base/jobs-eu"]);
    await expect(queueFollowupLetter(id)).rejects.toThrow(/Pick the branch/);
    await expect(queueFollowupLetter(id, { baseRef: "master" })).rejects.toThrow(/Pick one of the branches/);

    expect((await finished(await queueFollowupLetter(id, { baseRef: "base/jobs" }))).status).toBe("READY");
    expect((await followupLetterView(id)).base).toEqual({ baseRef: "base/jobs", letterPath: "letter.tex" });
    expect(await git("log", "-1", "--format=%P", `dossier-${id}-followup`)).toBe(await git("rev-parse", "base/jobs"));
  }, 60_000);

  it("stops at the page limit after two shortening rounds, keeps no version, and still removes the worktree", async () => {
    const { id } = await application("Hannover, Germany", "Hybrid");
    const run = await finished(await queueFollowupLetter(id, { instructions: "FORCE_OVERFLOW NEVER_FIT" }));
    expect(run.status).toBe("FAILED");
    expect(run.error).toMatch(/still has \d pages after two shortening rounds \(maximum 1\)/);
    expect((run.steps as Step[]).map((step) => step.name)).toContain("Shorten follow-up letter: round 2: generate");
    expect(await db.applicationArtifact.count({ where: { applicationId: id } })).toBe(0);
    await worktreeGone(id);
    await expect(db.application.update({ where: { id }, data: { documentMode: "NATIVE" } }).then(() => queueFollowupLetter(id))).rejects.toThrow(/Only a LaTeX application/);
  }, 60_000);
});
