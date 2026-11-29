import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createTestClient, resetDatabase } from "@/test/db";

const db = createTestClient();
vi.mock("@/lib/prisma", () => ({ get prisma() { return db; } }));

import { saveSettings } from "@/lib/settings-data";

import { sweepContacts, sweepUnsentDrafts } from "./data-retention";

const now = new Date("2026-11-29T12:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

beforeEach(() => resetDatabase(db));
afterAll(() => db.$disconnect());

describe("sweepUnsentDrafts", () => {
  it("deletes drafts never sent and unchanged for 14 days by default, and nothing else", async () => {
    const stale = await db.application.create({ data: { title: "Stale draft", updatedAt: daysAgo(20) } });
    const edited = await db.application.create({ data: { title: "Draft with a recent note", updatedAt: daysAgo(20) } });
    await db.note.create({ data: { applicationId: edited.id, body: "Still on it", createdAt: daysAgo(2), updatedAt: daysAgo(2) } });
    const preparing = await db.application.create({ data: { title: "Preparing", updatedAt: daysAgo(20) } });
    await db.preparationRun.create({ data: { applicationId: preparing.id, kind: "prepare", status: "RUNNING", snapshot: {}, createdAt: daysAgo(20) } });
    const sent = await db.application.create({ data: { title: "Sent", status: "SENT", sentAt: daysAgo(30), updatedAt: daysAgo(30) } });
    const recent = await db.application.create({ data: { title: "Recent draft", updatedAt: daysAgo(3) } });

    expect(await sweepUnsentDrafts(now)).toBe(1);
    expect((await db.application.findMany({ select: { id: true } })).map((row) => row.id).sort()).toEqual([edited.id, preparing.id, sent.id, recent.id].sort());
    expect(await db.application.findUnique({ where: { id: stale.id } })).toBeNull();
  });

  it("keeps every draft when set to never delete", async () => {
    await saveSettings({ draftRetentionDays: 0 });
    await db.application.create({ data: { title: "Old draft", updatedAt: daysAgo(400) } });
    expect(await sweepUnsentDrafts(now)).toBe(0);
    expect(await db.application.count()).toBe(1);
  });
});

describe("sweepContacts", () => {
  it("keeps found contacts by default, and deletes them after the chosen days", async () => {
    const application = await db.application.create({ data: { title: "Sent", status: "SENT", sentAt: daysAgo(60) } });
    const research = await db.companyResearch.create({ data: { applicationId: application.id, status: "READY", brief: { summary: "Acme" } } });
    await db.companyContact.createMany({
      data: [
        { researchId: research.id, role: "RECRUITER", channel: "EMAIL", value: "old@acme.io", check: "VERIFIED", createdAt: daysAgo(40) },
        { researchId: research.id, role: "CEO", channel: "EMAIL", value: "new@acme.io", check: "VERIFIED", createdAt: daysAgo(5) },
      ],
    });
    expect(await sweepContacts(now)).toBe(0);
    await saveSettings({ contactRetentionDays: 30 });
    expect(await sweepContacts(now)).toBe(1);
    expect((await db.companyContact.findMany()).map((contact) => contact.value)).toEqual(["new@acme.io"]);
    expect(await db.companyResearch.findUniqueOrThrow({ where: { id: research.id } })).toMatchObject({ brief: { summary: "Acme" } });
  });
});
