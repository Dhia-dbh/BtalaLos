"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toastResult } from "@/components/toast";
import { saveSearchInterests } from "./actions";

export function SearchInterests({ initial }: { initial: string }) {
  const [text, setText] = useState(initial), [saved, setSaved] = useState(initial), [busy, setBusy] = useState(false);
  const router = useRouter();
  return <details className="mx-10 mb-5 rounded-panel border border-line bg-card p-5"><summary className="cursor-pointer text-sm font-medium">Your search interests and scoring context</summary><div className="mt-3 flex flex-col gap-3"><p className="text-sm text-muted">Scoring uses your Btalalos Profile and the interests below. Your LaTeX CV is not automatically imported. Interests guide relevance; they are never treated as qualifications. Saving clears old fit scores. Use the search fields to enforce country, date and remote filters.</p><Textarea label="Search interests" rows={4} maxLength={6000} value={text} onChange={(event) => setText(event.target.value)} hint="Desired job roles, PhD topics, preferred locations and exclusions. These are your preferences, not evidence of experience." /><Button className="self-start" disabled={busy || text === saved} onClick={async () => { setBusy(true); const result = toastResult(await saveSearchInterests({ text })); setBusy(false); if (result.ok) { setSaved(text); router.refresh(); } }}>Save interests and clear old scores</Button></div></details>;
}
