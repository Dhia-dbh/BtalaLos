import { NextResponse } from "next/server";
import { z } from "zod";

import { ActionError } from "@/lib/action";
import { AiError } from "@/lib/ai/errors";
import { deleteContact, selectContact } from "@/lib/company-research/data";
import { contactsView, draftFollowupEmail, draftLinkedInNote, draftNativeFollowupLetter, sendFollowup } from "@/lib/company-research/followup";
import { queueCompanyResearch } from "@/lib/company-research/job";
import { queueFollowupLetter } from "@/lib/preparation/followup";
import { prisma } from "@/lib/prisma";
import { route } from "@/lib/route";

// An application's company research and contacts, for its Overview tab, and
// the follow-up written to them: a LinkedIn note, an email, and a letter.

const id = z.string().min(1).max(100);
const failure = (error: unknown) =>
  NextResponse.json(
    { error: error instanceof ActionError || error instanceof AiError ? error.message : error instanceof z.ZodError ? "That request isn't valid." : "Company research failed. Try again." },
    { status: 422 },
  );

export const GET = route<RouteContext<"/api/company/[action]">>(async (request, { params }) => {
  try {
    if ((await params).action !== "research") return NextResponse.json({ error: "Unknown company action." }, { status: 404 });
    return NextResponse.json(await contactsView(id.parse(request.nextUrl.searchParams.get("applicationId"))));
  } catch (error) {
    return failure(error);
  }
});

export const POST = route<RouteContext<"/api/company/[action]">>(async (request, { params }) => {
  try {
    const { action } = await params;
    const input = z
      .object({
        applicationId: id,
        contactId: id.optional(),
        instructions: z.string().max(4000).optional(),
        baseRef: z.string().max(200).optional(),
        subject: z.string().max(500).optional(),
        body: z.string().max(20_000).optional(),
      })
      .parse(await request.json());
    const { applicationId } = input;
    let unverified: string[] | undefined;
    if (action === "research") await queueCompanyResearch(applicationId, { requested: true });
    else if (action === "select") await selectContact(applicationId, id.parse(input.contactId));
    else if (action === "delete-contact") await deleteContact(applicationId, id.parse(input.contactId));
    else if (action === "linkedin-note") ({ unverified } = await draftLinkedInNote(applicationId, id.parse(input.contactId)));
    else if (action === "followup-email") ({ unverified } = await draftFollowupEmail(applicationId, id.parse(input.contactId)));
    else if (action === "followup-letter") {
      const { documentMode } = await prisma.application.findUniqueOrThrow({ where: { id: applicationId }, select: { documentMode: true } });
      if (documentMode === "LATEX") await queueFollowupLetter(applicationId, { instructions: input.instructions, baseRef: input.baseRef || undefined });
      else await draftNativeFollowupLetter(applicationId, input.instructions);
    } else if (action === "send-followup") await sendFollowup(applicationId, { contactId: id.parse(input.contactId), subject: input.subject ?? "", body: input.body ?? "" });
    else return NextResponse.json({ error: "Unknown company action." }, { status: 404 });
    return NextResponse.json({ ...(await contactsView(applicationId)), ...(unverified ? { unverified } : {}) });
  } catch (error) {
    return failure(error);
  }
});
