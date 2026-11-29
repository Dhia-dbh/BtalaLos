import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatCall } from "@/lib/ai/provider";
import { createTestClient, resetDatabase } from "@/test/db";

const db = createTestClient();
const state = vi.hoisted(() => ({ calls: [] as ChatCall[], mail: [] as Record<string, unknown>[], note: "Hi Jane, I applied for the Data engineer role. Your Kafka platform is close to my own work." }));
vi.mock("@/lib/prisma", () => ({ get prisma() { return db; } }));
vi.mock("@/lib/ai/config", () => ({ isAiConfigured: async () => true }));
vi.mock("@/lib/ai", async () => {
  const { MockProvider } = await import("@/lib/ai/providers/mock");
  const replies: Record<string, () => unknown> = {
    linkedin_note: () => ({ note: state.note }),
    followup_email: () => ({ subject: "Data engineer application", greeting: "Dear Jane,", paragraphs: ["I applied last week."], signOff: "Kind regards," }),
    cover_letter: () => ({ recipient: "Acme · Hiring team", greeting: "Dear Jane,", paragraphs: [{ label: "Why Acme", text: "Your Kafka platform matches my work." }], signOff: "Kind regards," }),
  };
  return { getAiProvider: async () => new MockProvider({ reply: (call) => { state.calls.push(call); return replies[call.json!.name](); } }) };
});
vi.mock("@/lib/pdf/render", () => ({ renderPdf: vi.fn(async (page: string) => new TextEncoder().encode(`%PDF ${page}`)) }));
vi.mock("@/lib/browser/service", () => ({ startMailRun: vi.fn(async (input: Record<string, unknown>) => { state.mail.push(input); return { id: "run-1" }; }) }));

import { saveBytes } from "@/lib/preparation/storage";

import { contactsView, draftFollowupEmail, draftLinkedInNote, draftNativeFollowupLetter, nativeFollowupLetter, sendFollowup } from "./followup";

let root: string;
beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "dossier-followup-"));
  vi.stubEnv("DOSSIER_DATA_DIR", root);
  vi.stubEnv("DOSSIER_PASSWORD", "argon2id:m=19456,t=2,p=1:wk-0a22NLDwpNVDMxLY9rw:x4bAXEh9EtlaTIqLiHwF_omyDOpcPtwPrV0_SJx_y2c");
  vi.stubEnv("DOSSIER_SECRET", "test-secret-test-secret-test-secret");
});
afterAll(async () => {
  await db.$disconnect();
  await rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});
beforeEach(async () => {
  await resetDatabase(db);
  state.calls = [];
  state.mail = [];
});

/** A sent native application with researched contacts. */
async function sentApplication() {
  const application = await db.application.create({
    data: {
      title: "Data engineer · Acme", company: "Acme", role: "Data engineer", postingText: "Data engineer at Acme. Kafka.", status: "SENT", sentAt: new Date("2026-11-18T10:00:00Z"),
      documents: { create: [
        { kind: "RESUME", units: [{ id: "summary", label: "Summary", text: "Kafka" }] },
        { kind: "COVER_LETTER", units: [{ id: "paragraph:1", label: "Letter", text: "The letter that was sent." }] },
      ] },
      companyResearch: { create: {
        status: "READY", website: "https://acme.io", domain: "acme.io", researchedAt: new Date(),
        brief: { summary: "Acme builds a Kafka platform for payments.", products: ["Streams"], teams: [], stack: ["Kafka"], values: [], sources: [] },
        contacts: { create: [
          { name: "Jane Doe", title: "Talent partner", role: "RECRUITER", channel: "EMAIL", value: "jane.doe@acme.io", check: "VERIFIED" },
          { name: "Jane Doe", title: "Talent partner", role: "RECRUITER", channel: "LINKEDIN", value: "https://www.linkedin.com/in/janedoe/", check: "CITED" },
        ] },
      } },
    },
    include: { companyResearch: { include: { contacts: true } } },
  });
  const contact = (channel: string) => application.companyResearch!.contacts.find((entry) => entry.channel === channel)!.id;
  return { id: application.id, email: contact("EMAIL"), linkedin: contact("LINKEDIN") };
}

describe("follow-up", () => {
  it("writes a LinkedIn note from the brief and the person, and keeps it with the research", async () => {
    const { id, linkedin } = await sentApplication();
    expect((await draftLinkedInNote(id, linkedin)).note).toBe(state.note);
    expect((await contactsView(id)).linkedinNote).toBe(state.note);
    const sent = JSON.stringify(state.calls[0]);
    expect(sent).toContain("Acme builds a Kafka platform for payments.");
    expect(sent).toContain("Jane Doe, Talent partner, Recruiter");
    expect(sent).not.toContain("jane.doe@acme.io");
    expect(sent).not.toContain("linkedin.com/in/janedoe");

    state.note = "x".repeat(201);
    await expect(draftLinkedInNote(id, linkedin)).rejects.toThrow(/over LinkedIn's 200/);
    expect((await contactsView(id)).linkedinNote).not.toHaveLength(201);
    await expect(draftLinkedInNote(id, "missing")).rejects.toThrow(/no longer there/);
  });

  it("writes the native letter for this employer without touching the one that was sent, and prints it", async () => {
    const { id } = await sentApplication();
    expect((await contactsView(id)).followup).toEqual({ documentMode: "NATIVE", hasCv: true, nativeLetter: false, latex: null });
    await draftNativeFollowupLetter(id, "Mention the payments team.");
    const prompt = JSON.stringify(state.calls[0]);
    expect(prompt).toContain("About the employer (from its own pages)");
    expect(prompt).toContain("Mention the payments team.");
    const units = await nativeFollowupLetter(id);
    expect(units?.find((unit) => unit.id === "paragraph:1")?.text).toBe("Your Kafka platform matches my work.");
    expect(units?.find((unit) => unit.id === "greeting")?.text).toBe("Dear Jane,");
    expect((await db.document.findFirstOrThrow({ where: { applicationId: id, kind: "COVER_LETTER" } })).units).toEqual([{ id: "paragraph:1", label: "Letter", text: "The letter that was sent." }]);
    expect((await contactsView(id)).followup.nativeLetter).toBe(true);
  });

  it("sends the edited email to the chosen address with the CV and the letter, for review", async () => {
    const { id, email, linkedin } = await sentApplication();
    expect(await draftFollowupEmail(id, email)).toMatchObject({ subject: "Data engineer application", body: expect.stringContaining("I applied last week.") });
    await expect(sendFollowup(id, { contactId: email, subject: "Edited", body: "Edited body" })).rejects.toThrow(/Write the follow-up letter first/);
    await draftNativeFollowupLetter(id);
    await expect(sendFollowup(id, { contactId: linkedin, subject: "Edited", body: "Edited body" })).rejects.toThrow(/Choose an email contact/);

    await sendFollowup(id, { contactId: email, subject: "Edited", body: "Edited body" });
    expect(state.mail).toEqual([
      expect.objectContaining({
        applicationId: id, kind: "outreach", to: "Jane Doe <jane.doe@acme.io>", subject: "Edited", body: "Edited body", artifactIds: [], transport: "api",
        renderedAttachments: [
          { fileName: "Application_CV.pdf", data: new TextEncoder().encode(`%PDF /print/resume/${id}`) },
          { fileName: "Application_Motivation_letter.pdf", data: new TextEncoder().encode(`%PDF /print/followup/${id}`) },
        ],
      }),
    ]);
    expect((await contactsView(id)).followupEmail).toEqual({ subject: "Edited", body: "Edited body" });
  });

  it("attaches the package's CV and the latest LaTeX letter version", async () => {
    const { id, email } = await sentApplication();
    const profile = await db.applicationProfile.create({ data: { name: "Job", items: [{ role: "cv" }, { role: "letter" }] } });
    await db.application.update({ where: { id }, data: { documentMode: "LATEX", packageProfileId: profile.id } });
    const run = await db.preparationRun.create({ data: { applicationId: id, kind: "prepare", status: "READY", snapshot: {} } });
    const stored = async (role: string, version: number, text: string, manifest = {}) =>
      db.applicationArtifact.create({ data: { applicationId: id, runId: run.id, role, version, ...(await saveBytes(new TextEncoder().encode(text))), manifest } });
    const cv = await stored("cv", 1, "%PDF cv");
    await stored("package", 1, "%PDF package", { cv: cv.id, letter: "letter", items: [], fileName: "A.pdf" });
    await stored("followup-letter", 1, "%PDF v1");
    await stored("followup-letter", 2, "%PDF v2");

    await sendFollowup(id, { contactId: email, subject: "Edited", body: "Edited body" });
    expect(state.mail[0]).toMatchObject({ artifactIds: [cv.id], renderedAttachments: [{ fileName: "Application_Motivation_letter.pdf", data: Buffer.from("%PDF v2") }] });
  });
});
