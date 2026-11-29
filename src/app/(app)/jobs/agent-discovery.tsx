"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { toast, toastResult } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useJob } from "@/hooks/use-job";
import type { JobView } from "@/lib/jobs/runner";

import { startDiscovery } from "./actions";

type Result = { searchId: string; reported: number; kept: number };

/**
 * "Ask the agent": the research agent searches the chosen job boards, and
 * Btalalos keeps what it can check on each posting's page, as a search of
 * its own. It takes minutes; progress shows here.
 */
export function AgentDiscovery({ boards, initialKeywords, initialCountry }: { boards: string[]; initialKeywords: string; initialCountry: string }) {
  const router = useRouter();
  const [keywords, setKeywords] = useState(initialKeywords);
  const [countries, setCountries] = useState(initialCountry);
  const [days, setDays] = useState(3);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(boards));
  const [jobId, setJobId] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);

  const start = async () => {
    if (jobId || !keywords.trim() || chosen.size === 0) return;
    const codes = countries.split(/[\s,]+/).map((code) => code.trim().toLowerCase()).filter(Boolean);
    if (codes.some((code) => !/^[a-z]{2}$/.test(code))) return void toast("Write countries as two-letter codes, such as de, fr, nl.");
    const result = toastResult(await startDiscovery({ keywords, countries: codes, maxAgeDays: days, boards: [...chosen] }));
    if (result.ok) setJobId(result.data.jobId);
  };
  const changed = (job: JobView<Result>) => {
    setStep(job.step);
    if (job.status === "FAILED") {
      setJobId(null);
      toast(job.error ?? "The research agent stopped. Try again.");
    }
    if (job.status === "DONE" && job.result) {
      setJobId(null);
      toast(`${job.result.kept} of ${job.result.reported} postings checked and kept.`);
      router.push(`/jobs?search=${job.result.searchId}`);
    }
  };

  return (
    <details className="mx-10 mb-5 rounded-panel border border-line bg-card p-5">
      <summary className="cursor-pointer text-sm font-medium">Ask the research agent to search job boards</summary>
      {jobId && <DiscoveryWatcher jobId={jobId} onChange={changed} />}
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void start();
        }}
      >
        <p className="text-sm text-muted">
          Your host CLI agent (Settings → Job search → Research agent) searches these boards like a person would, never LinkedIn. Btalalos then opens each posting it reports and keeps only the ones whose page it can check, with the employer&apos;s own publish date where the board has one. It takes a few minutes.
        </p>
        <Input label="What to look for" value={keywords} maxLength={200} required placeholder="python developer" onChange={(event) => setKeywords(event.target.value)} />
        <div className="flex flex-wrap gap-3">
          <Input label="Countries" hint="Two-letter codes; empty for anywhere" value={countries} onChange={(event) => setCountries(event.target.value)} placeholder="de, fr, nl" className="w-56" />
          <Input label="Posted within (days)" type="number" min={1} max={30} value={days} onChange={(event) => setDays(Math.min(30, Math.max(1, Number(event.target.value) || 1)))} className="w-44" />
        </div>
        <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
          <legend className="mb-2 text-sm font-medium">Boards</legend>
          {boards.map((board) => (
            <Checkbox
              key={board}
              label={board}
              checked={chosen.has(board)}
              onChange={(event) => setChosen((current) => { const next = new Set(current); if (event.target.checked) next.add(board); else next.delete(board); return next; })}
            />
          ))}
        </fieldset>
        <Button className="self-start" type="submit" aria-disabled={Boolean(jobId) || !keywords.trim() || chosen.size === 0 || undefined}>
          {jobId ? "Searching…" : "Ask the agent"}
        </Button>
        {jobId && (
          <p role="status" className="text-meta text-muted">
            {step ?? "Starting…"}
          </p>
        )}
      </form>
    </details>
  );
}

function DiscoveryWatcher({ jobId, onChange }: { jobId: string; onChange: (job: JobView<Result>) => void }) {
  useJob<Result>(jobId, 0, onChange);
  return null;
}
