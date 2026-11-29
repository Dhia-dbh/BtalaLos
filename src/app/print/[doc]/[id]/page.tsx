import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { TailoredLetter, TailoredResume } from "@/components/documents/tailored-documents";
import { calendarDay, loadDocuments } from "@/lib/application-documents";
import { nativeFollowupLetter } from "@/lib/company-research/followup";
import { verifyPrintAccess } from "@/lib/pdf/print-access";
import { printCss } from "@/lib/themes";

export const metadata: Metadata = { title: "Tailored document", robots: { index: false } };

/**
 * An application's tailored resume (/print/resume/{id}) or cover letter
 * (/print/letter/{id}) on its own, for the PDF renderer (E8-8) to print. A
 * follow-up letter (/print/followup/{id}, company contacts) takes the cover
 * letter's design with the follow-up's own text and date.
 */
export default async function PrintTailoredDocumentPage({ params }: PageProps<"/print/[doc]/[id]">) {
  const { doc, id } = await params;
  if (doc !== "resume" && doc !== "letter" && doc !== "followup") notFound();
  await verifyPrintAccess(`/print/${doc}/${id}`);
  const { application, profile, settings, resume, letter, includeReferences, letterDate } = await loadDocuments(id);
  const followup = doc === "followup" ? await nativeFollowupLetter(id) : null;
  const document = doc === "resume" ? resume : doc === "letter" ? letter : letter && followup && { theme: letter.theme, units: followup };
  if (!document) notFound();

  return (
    <>
      <style>{printCss(document.theme, settings.paper)}</style>
      {doc === "resume" ? (
        <TailoredResume
          resume={document}
          profile={profile}
          paper={settings.paper}
          followThemeLayout={application.followThemeLayout}
          showPhoto={application.showPhoto}
          language={application.language}
          includeReferences={includeReferences}
        />
      ) : (
        <TailoredLetter
          letter={document}
          profile={profile}
          paper={settings.paper}
          company={application.company}
          location={application.location}
          tone={application.tone}
          date={followup ? calendarDay() : letterDate}
          dateFormat={settings.dateFormat}
          language={application.language}
        />
      )}
    </>
  );
}
