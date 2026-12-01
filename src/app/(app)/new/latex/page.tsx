import { loadSettings } from "@/lib/settings-data";
import { PageHeader } from "@/components/page-header";
import { NewLatex } from "@/components/preparation/new-latex";
import { loadProject } from "@/lib/preparation/data";
import { projectSchema } from "@/lib/preparation/types";
import { prisma } from "@/lib/prisma";
import { safeLink, postingText } from "@/lib/job-search/search";
import { foundFromPosting } from "@/lib/postings";
import { getStartup, startupPostingText } from "@/lib/startups/store";
import { postingRule } from "@/lib/preparation/followup-template";
export const metadata = { title: "New LaTeX application" };
export default async function NewLatexPage({
  searchParams,
}: PageProps<"/new/latex">) {
  const { posting, startup, url } = await searchParams;
  const [project, settings] = await Promise.all([loadProject(), loadSettings()]);
  const profiles = await prisma.applicationProfile.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const source =
    typeof posting === "string"
      ? await prisma.posting.findUnique({ where: { id: posting } })
      : null;
  const startupSource =
    typeof startup === "string" ? await getStartup(startup) : null;
  return (
    <>
      <PageHeader
        title="New LaTeX application"
        description="Tailor your existing CV and cover letter to a job posting."
      />
      <NewLatex
        profiles={profiles}
        globalEmailDraftMode={settings.emailDraftMode}
        templates={settings.followupTemplates}
        detectedRule={source ? postingRule(source) : null}
        initialCli={project}
        configured={projectSchema.safeParse(project).success}
        initialPosting={
          source
            ? postingText(foundFromPosting(source))
            : startupSource
              ? startupPostingText(startupSource)
              : ""
        }
        initialUrl={source?.url ?? startupSource?.website ?? (typeof url === "string" ? safeLink(url) : "")}
      />
    </>
  );
}
