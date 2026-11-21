import { NextResponse } from "next/server";
import { z } from "zod";
import { route } from "@/lib/route";
import { prisma } from "@/lib/prisma";
import { draftRecruiterFollowup, findRecruiter, saveRecruiterFollowup } from "@/lib/recruiter-followup-service";

const idSchema = z.string().min(1).max(100);
const editSchema = z.object({ applicationId: idSchema, revision: z.number().int().min(1), selectedUrl: z.string().max(2000), message: z.string().max(2000) });
const failure = (error: unknown) => NextResponse.json({ error: error instanceof Error ? error.message : "Recruiter follow-up failed." }, { status: 422 });

export const GET = route<RouteContext<"/api/recruiter/[action]">>(async (request, { params }) => {
  try {
    if ((await params).action !== "draft") return NextResponse.json({ error: "Unknown recruiter action." }, { status: 404 });
    const applicationId = idSchema.parse(request.nextUrl.searchParams.get("applicationId"));
    const application = await prisma.application.findUniqueOrThrow({ where: { id: applicationId }, select: { applicationType: true } });
    if (application.applicationType !== "JOB") throw new Error("Recruiter follow-up is available for job applications.");
    return NextResponse.json(await prisma.recruiterFollowup.findUnique({ where: { applicationId } }));
  } catch (error) { return failure(error); }
});

export const POST = route<RouteContext<"/api/recruiter/[action]">>(async (request, { params }) => {
  try {
    const { action } = await params, input = await request.json();
    if (action === "find") {
      const found = await findRecruiter(idSchema.parse(input.applicationId));
      return NextResponse.json(found.message ? found : await draftRecruiterFollowup(found.applicationId, found.revision, ""));
    }
    if (action === "generate") {
      const { applicationId, revision, selectedUrl } = editSchema.omit({ message: true }).parse(input);
      return NextResponse.json(await draftRecruiterFollowup(applicationId, revision, selectedUrl));
    }
    if (action === "save") {
      const { applicationId, revision, selectedUrl, message } = editSchema.parse(input);
      return NextResponse.json(await saveRecruiterFollowup(applicationId, revision, selectedUrl, message));
    }
    return NextResponse.json({ error: "Unknown recruiter action." }, { status: 404 });
  } catch (error) { return failure(error); }
});
