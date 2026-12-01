import "server-only";

import { z } from "zod";

import type { Prisma } from "@/generated/prisma/client";
import { ActionError } from "@/lib/action";
import { AiError } from "@/lib/ai/errors";
import { applicationTypeSchema } from "@/lib/application-type";
import { briefText, parseBrief } from "@/lib/company-research/data";
import { DEFAULT_GENERATION_PROMPTS, generationPrompts, LATEX_DOCUMENT_RULES, promptsForApplication } from "@/lib/generation-prompts";
import { defineJob, startJob, type JobContext } from "@/lib/jobs/runner";
import { logServerError } from "@/lib/log";
import { prisma } from "@/lib/prisma";
import { loadFactTexts } from "@/lib/profile-data";
import { loadSettings } from "@/lib/settings-data";

import { loadProject } from "./data";
import { followupTemplate, type FollowupTemplate } from "./followup-template";
import { preparationTools } from "./service";
import { projectSchema, type PdfResult, type Project, type Step } from "./types";
import { checksum, workerOperation } from "./worker";

// A LaTeX application's follow-up letter (company contacts): written from the
// user's base letter for its kind of job, on the branch dossier-<id>-followup
// in a worktree that lasts one run. Each finished version is one commit and
// one "followup-letter" artifact; a refinement adds the next on the same
// branch. The package that was sent is never touched.

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export const FOLLOWUP_LETTER_ROLE = "followup-letter";

type FollowupSnapshot = {
  project: Pick<Project, "repository" | "engine" | "provider" | "model" | "effort">;
  template: Pick<FollowupTemplate, "baseRef" | "letterPath">;
  pageLimit: number;
  instructions: string;
  company: string;
  role: string;
  posting: string;
  brief: string;
  facts: string[];
  letterPrompt: string;
};
type Manifest = { commit?: string; baseRef?: string; letterPath?: string };

/**
 * The base a follow-up letter starts from: the one its first version used,
 * else the template rule's, else the branch the user picked. Null when no
 * rule decides and nothing was picked.
 */
async function letterBase(applicationId: string, picked?: string): Promise<Pick<FollowupTemplate, "baseRef" | "letterPath"> | null> {
  const [application, latest, { followupTemplates }] = await Promise.all([
    prisma.application.findUniqueOrThrow({ where: { id: applicationId }, select: { applicationType: true, baseRule: true, location: true, mode: true, posting: { select: { place: true, workMode: true } } } }),
    prisma.applicationArtifact.findFirst({ where: { applicationId, role: FOLLOWUP_LETTER_ROLE }, orderBy: { version: "desc" }, select: { manifest: true } }),
    loadSettings(),
  ]);
  const used = latest?.manifest as Manifest | undefined;
  if (used?.baseRef && used.letterPath) return { baseRef: used.baseRef, letterPath: used.letterPath };
  if (picked) {
    const template = followupTemplates.find((entry) => entry.baseRef === picked);
    if (!template) throw new ActionError("Pick one of the branches in Settings → LaTeX project.");
    return template;
  }
  return followupTemplate(application, followupTemplates);
}

export type FollowupLetterView = {
  versions: { id: string; version: number; pages: number | null; commit: string; createdAt: string }[];
  run: { status: string; error: string | null } | null;
  /** The base the next version starts from; null when the user has to pick a branch. */
  base: Pick<FollowupTemplate, "baseRef" | "letterPath"> | null;
  branches: string[];
};

export async function followupLetterView(applicationId: string): Promise<FollowupLetterView> {
  const [versions, run, base, { followupTemplates }] = await Promise.all([
    prisma.applicationArtifact.findMany({ where: { applicationId, role: FOLLOWUP_LETTER_ROLE }, orderBy: { version: "desc" }, select: { id: true, version: true, pages: true, manifest: true, createdAt: true } }),
    prisma.preparationRun.findFirst({ where: { applicationId, kind: FOLLOWUP_LETTER_ROLE }, orderBy: { createdAt: "desc" }, select: { status: true, error: true } }),
    letterBase(applicationId),
    loadSettings(),
  ]);
  return {
    versions: versions.map((file) => ({ id: file.id, version: file.version, pages: file.pages, commit: (file.manifest as Manifest).commit ?? "", createdAt: file.createdAt.toISOString() })),
    run,
    base,
    branches: [...new Set(followupTemplates.map((template) => template.baseRef))],
  };
}

/** "Write letter" or "Refine letter": queues the next version. */
export async function queueFollowupLetter(applicationId: string, { instructions = "", baseRef }: { instructions?: string; baseRef?: string } = {}): Promise<string> {
  const application = await prisma.application.findUniqueOrThrow({
    where: { id: applicationId },
    select: { documentMode: true, applicationType: true, company: true, role: true, title: true, postingText: true, companyResearch: { select: { brief: true } } },
  });
  if (application.documentMode !== "LATEX") throw new ActionError("Only a LaTeX application's follow-up letter is written in its project.");
  const base = await letterBase(applicationId, baseRef);
  if (!base) throw new ActionError("Pick the branch this letter starts from.");
  const project = projectSchema.parse(await loadProject());
  const settings = await loadSettings();
  const type = applicationTypeSchema.parse(application.applicationType);
  const snapshot: FollowupSnapshot = {
    project: { repository: project.repository, engine: project.engine, provider: project.provider, model: project.model, effort: project.effort },
    template: base,
    pageLimit: type === "JOB" ? 1 : settings.phdLetterPageLimit,
    instructions: instructions.trim(),
    company: application.company,
    role: application.role || application.title,
    posting: application.postingText,
    brief: briefText(parseBrief(application.companyResearch?.brief)),
    facts: [...(await loadFactTexts(null)), ...(await loadFactTexts(applicationId))],
    letterPrompt: promptsForApplication(generationPrompts(settings), type).latexLetterPrompt ?? DEFAULT_GENERATION_PROMPTS.latexLetterPrompt,
  };
  let run;
  try {
    run = await prisma.preparationRun.create({ data: { applicationId, kind: FOLLOWUP_LETTER_ROLE, activeKey: applicationId, snapshot: json(snapshot) } });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") throw new ActionError("This application already has an active preparation.");
    throw error;
  }
  try {
    const jobId = await startJob(followupLetterJob, { runId: run.id }, { key: `preparation:${applicationId}`, applicationId });
    await prisma.preparationRun.update({ where: { id: run.id }, data: { jobId } });
    return run.id;
  } catch (error) {
    await prisma.preparationRun.update({ where: { id: run.id }, data: { status: "FAILED", activeKey: null, error: "Could not queue the follow-up letter." } });
    throw error;
  }
}

export const followupLetterJob = defineJob({
  type: "followup-letter",
  input: z.object({ runId: z.string() }),
  result: z.object({ artifactId: z.string() }),
  async run({ runId }, context) {
    return runFollowupLetter(runId, context);
  },
});

function letterPrompt(snapshot: FollowupSnapshot, instruction: string, letter: string): string {
  return `${LATEX_DOCUMENT_RULES}
FOLLOW-UP LETTER:
The candidate already applied for this role and now writes to someone at the employer. The letter goes with that message. Align the candidate's interests and work with the employer's field, vision and the expertise of the team they would join, using only what ABOUT THE EMPLOYER says about it. Keep the letter's LaTeX structure, header and sign-off. Never use semicolons, en dashes or em dashes.
DOCUMENT LIMITS:
The letter may use at most ${snapshot.pageLimit} ${snapshot.pageLimit === 1 ? "page" : "pages"}.
MOTIVATION LETTER INSTRUCTIONS:
${snapshot.letterPrompt}
APPLICATION INSTRUCTIONS:
${instruction}
COMPANY AND ROLE:
${snapshot.role} at ${snapshot.company}
ABOUT THE EMPLOYER:
${snapshot.brief || "Nothing known beyond the posting."}
POSTING:
${snapshot.posting}
OTHER RELEVANT INFORMATION:
${JSON.stringify(snapshot.facts)}
SOURCE FILES:
${JSON.stringify({ [snapshot.template.letterPath]: letter })}`;
}

async function runFollowupLetter(runId: string, context: JobContext): Promise<{ artifactId: string }> {
  const run = await prisma.preparationRun.findUniqueOrThrow({ where: { id: runId } });
  const snapshot = run.snapshot as unknown as FollowupSnapshot;
  const { applicationId } = run;
  const steps = run.steps as unknown as Step[];
  await prisma.preparationRun.update({ where: { id: runId }, data: { status: "RUNNING", error: null, finishedAt: null } });
  const { step, operation, generate, artifact } = preparationTools({ runId, applicationId, project: snapshot.project, steps }, context);
  const { baseRef, letterPath } = snapshot.template;
  const where = { repository: snapshot.project.repository, applicationId, followup: true };
  // Before the outcome is recorded, so the next run never meets this one's
  // worktree. Not under the run's signal, so a cancelled run is cleaned up
  // too; a worktree that stays anyway is replaced by the next run.
  const removeWorktree = () => workerOperation(`${runId}-followup-remove`, { kind: "remove-worktree", ...where }).catch((error) => logServerError("followup-letter: remove worktree", error));
  try {
    const opened = await step("Create follow-up worktree", () =>
      operation<{ branch: string; commit: string; created: boolean; files: Record<string, string> }>("followup-worktree", { kind: "worktree", ...where, baseRef, letterPath }),
    );
    let letter = opened.files[letterPath];
    const write = async (name: string, instruction: string) => {
      const answer = await step(`${name}: generate`, () =>
        generate(name, z.object({ files: z.array(z.object({ path: z.enum([letterPath]), content: z.string().max(1_048_576) })).length(1) }), letterPrompt(snapshot, instruction, letter)),
      );
      await step(`${name}: apply`, () => operation(`${name}-apply`, { kind: "apply", ...where, expected: { [letterPath]: checksum(letter) }, files: answer.files }));
      letter = answer.files[0].content;
    };
    await write(
      "Tailor follow-up letter",
      `${opened.created ? "SOURCE FILES hold the base letter for this kind of job. Write this employer's follow-up letter from it." : "SOURCE FILES hold the follow-up letter already written for this employer. Change it only as the user's instructions ask."} ${snapshot.instructions}`,
    );
    // Only the version that fits is kept: drafts that overflow aren't stored.
    let pdf: Uint8Array = new Uint8Array();
    const compile = (round: number) =>
      step(`Compile follow-up letter: round ${round}`, async () => {
        const result = await operation<PdfResult>(`followup-compile-${round}`, { kind: "compile", ...where, entrypoint: letterPath, engine: snapshot.project.engine, expected: { [letterPath]: checksum(letter) } });
        pdf = Buffer.from(result.data, "base64");
        if (checksum(pdf) !== result.checksum) throw new ActionError("Worker PDF checksum mismatch.");
        return { pages: result.pages, text: result.text ?? "" };
      });
    let compiled = await compile(0);
    for (let round = 1; round <= 2 && compiled.pages > snapshot.pageLimit; round++) {
      await write(`Shorten follow-up letter: round ${round}`, `Shorten only overflowing content. The letter has ${compiled.pages} pages (maximum ${snapshot.pageLimit}). Keep verified facts and the layout. ${snapshot.instructions}`);
      compiled = await compile(round);
    }
    await step("Validate follow-up letter page limit", async () => {
      if (compiled.pages > snapshot.pageLimit) throw new ActionError(`The letter still has ${compiled.pages} pages after two shortening rounds (maximum ${snapshot.pageLimit}). Refine it with shorter instructions.`);
      return true;
    });
    const previous = await prisma.applicationArtifact.findFirst({ where: { applicationId, role: FOLLOWUP_LETTER_ROLE }, orderBy: { version: "desc" }, select: { version: true } });
    const version = (previous?.version ?? 0) + 1;
    const committed = await step("Commit follow-up letter", () =>
      operation<{ commit: string }>("followup-commit", { kind: "commit", ...where, message: `Follow-up letter v${version}`, expected: { [letterPath]: checksum(letter) } }),
    );
    const saved = await step("Save follow-up letter", async () =>
      (await artifact(FOLLOWUP_LETTER_ROLE, pdf, { commit: committed.commit, branch: opened.branch, baseRef, letterPath, instructions: snapshot.instructions, text: compiled.text }, compiled.pages)).id,
    );
    await removeWorktree();
    await prisma.preparationRun.update({ where: { id: runId }, data: { status: "READY", activeKey: null, finishedAt: new Date() } });
    return { artifactId: saved };
  } catch (error) {
    await removeWorktree();
    const message = error instanceof Error ? error.message : "The follow-up letter failed.";
    await prisma.preparationRun.update({ where: { id: runId }, data: { status: context.signal.aborted ? "CANCELLED" : "FAILED", activeKey: null, error: message, finishedAt: new Date() } });
    throw new AiError("provider", message);
  }
}
