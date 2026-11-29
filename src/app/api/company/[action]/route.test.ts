import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ActionError } from "@/lib/action";
import { getSession } from "@/lib/auth/session";
import { contactsView, draftLinkedInNote, draftNativeFollowupLetter, sendFollowup } from "@/lib/company-research/followup";
import { queueFollowupLetter } from "@/lib/preparation/followup";
import { prisma } from "@/lib/prisma";

import { POST } from "./route";

vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { application: { findUniqueOrThrow: vi.fn() } } }));
vi.mock("@/lib/company-research/data", () => ({ deleteContact: vi.fn(), selectContact: vi.fn() }));
vi.mock("@/lib/company-research/job", () => ({ queueCompanyResearch: vi.fn() }));
vi.mock("@/lib/company-research/followup", () => ({ contactsView: vi.fn(), draftFollowupEmail: vi.fn(), draftLinkedInNote: vi.fn(), draftNativeFollowupLetter: vi.fn(), sendFollowup: vi.fn() }));
vi.mock("@/lib/preparation/followup", () => ({ queueFollowupLetter: vi.fn() }));

const post = (action: string, input: unknown) =>
  POST(
    new NextRequest(`http://localhost:3000/api/company/${action}`, { method: "POST", headers: { origin: "http://localhost:3000", host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify(input) }),
    { params: Promise.resolve({ action }) },
  );

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getSession).mockResolvedValue({ persistent: false, issuedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) });
  vi.mocked(contactsView).mockResolvedValue({ status: "READY" } as Awaited<ReturnType<typeof contactsView>>);
});

describe("company follow-up routes", () => {
  it("returns the view with what the fact guard flagged in a written note", async () => {
    vi.mocked(draftLinkedInNote).mockResolvedValue({ note: "Hi", unverified: ["Kafka"] });
    const response = await post("linkedin-note", { applicationId: "app1", contactId: "c1" });
    expect(await response.json()).toEqual({ status: "READY", unverified: ["Kafka"] });
    expect(draftLinkedInNote).toHaveBeenCalledWith("app1", "c1");
    expect((await post("linkedin-note", { applicationId: "app1" })).status).toBe(422);
  });

  it("writes the letter in the LaTeX project or as a native letter, by the application's mode", async () => {
    vi.mocked(prisma.application.findUniqueOrThrow).mockResolvedValueOnce({ documentMode: "LATEX" } as never).mockResolvedValueOnce({ documentMode: "NATIVE" } as never);
    await post("followup-letter", { applicationId: "app1", instructions: "Shorter.", baseRef: "" });
    expect(queueFollowupLetter).toHaveBeenCalledWith("app1", { instructions: "Shorter.", baseRef: undefined });
    await post("followup-letter", { applicationId: "app1", instructions: "Shorter." });
    expect(draftNativeFollowupLetter).toHaveBeenCalledWith("app1", "Shorter.");
  });

  it("sends for review, shows the service's own errors, and refuses unknown actions", async () => {
    await post("send-followup", { applicationId: "app1", contactId: "c1", subject: "S", body: "B" });
    expect(sendFollowup).toHaveBeenCalledWith("app1", { contactId: "c1", subject: "S", body: "B" });
    vi.mocked(sendFollowup).mockRejectedValue(new ActionError("Write the follow-up letter first."));
    const refused = await post("send-followup", { applicationId: "app1", contactId: "c1", subject: "S", body: "B" });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({ error: "Write the follow-up letter first." });
    expect((await post("tweet", { applicationId: "app1" })).status).toBe(404);
  });
});
