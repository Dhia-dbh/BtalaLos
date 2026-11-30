import type { Metadata } from "next";
import { BrowserRuns } from "@/components/browser/runs";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Application automation" };
export default function AutomationPage() {
  return (
    <>
      <PageHeader title="Application automation" description="Follow browser progress, answer missing questions, and review the final details before submission." />
      <div className="flex max-w-[960px] min-w-0 flex-col px-page pb-[72px]">
        <BrowserRuns />
      </div>
    </>
  );
}
