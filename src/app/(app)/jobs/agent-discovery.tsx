"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { toast, toastResult } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useJob } from "@/hooks/use-job";
import type { JobView } from "@/lib/jobs/runner";
import type { DiscoveryProfile } from "@/lib/research/types";

import { saveDiscoveryProfile, startDiscovery } from "./actions";

type Result = { searchId: string; reported: number; kept: number };

/**
 * "Ask the agent": the research agent searches the chosen job boards, and
 * Btalalos keeps what it can check on each posting's page, as a search of
 * its own. It takes minutes; progress shows here. Saved search profiles
 * fill the fields in one pick.
 */
export function AgentDiscovery({ boards, profiles, initialKeywords, initialCountry }: { boards: string[]; profiles: DiscoveryProfile[]; initialKeywords: string; initialCountry: string }) {
  const router = useRouter();
  const [profileId, setProfileId] = useState("");
  const [newName, setNewName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [keywords, setKeywords] = useState(initialKeywords);
  const [countries, setCountries] = useState(initialCountry);
  const [days, setDays] = useState(3);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(boards));
  const [jobId, setJobId] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);

  const countryCodes = () => {
    const codes = countries.split(/[\s,]+/).map((code) => code.trim().toLowerCase()).filter(Boolean);
    if (codes.some((code) => !/^[a-z]{2}$/.test(code))) return void toast("Write countries as two-letter codes, such as de, fr, nl.");
    return codes;
  };
  const pick = (id: string) => {
    setProfileId(id);
    setNewName(null);
    const profile = profiles.find((entry) => entry.id === id);
    if (!profile) return;
    setKeywords(profile.keywords);
    setCountries(profile.countries.join(", "));
    setDays(profile.maxAgeDays);
    setChosen(new Set(profile.boards.filter((board) => boards.includes(board))));
  };
  const save = async (id: string | null, name: string) => {
    if (saving) return;
    if (!keywords.trim()) return void toast("Write what to look for first.");
    if (!name.trim()) return void toast("Give the profile a name.");
    const codes = countryCodes();
    if (!codes) return;
    setSaving(true);
    const result = toastResult(await saveDiscoveryProfile({ id, name, keywords, countries: codes, maxAgeDays: days, boards: [...chosen] }));
    setSaving(false);
    if (!result.ok) return;
    setProfileId(result.data.id);
    setNewName(null);
    router.refresh();
  };
  const current = profiles.find((profile) => profile.id === profileId);

  const start = async () => {
    if (jobId || !keywords.trim() || chosen.size === 0) return;
    const codes = countryCodes();
    if (!codes) return;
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
    <>
      {jobId && <DiscoveryWatcher jobId={jobId} onChange={changed} />}
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void start();
        }}
      >
        <p className="text-sm text-muted">
          Your host CLI agent searches these boards like a person would, never LinkedIn. Btalalos keeps only the postings whose page it can check. Takes a few minutes. Set it up in Settings → Job search.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <Select label="Search profile" value={profileId} onChange={(event) => pick(event.target.value)} className="w-64">
            <option value="">No profile</option>
            {profiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.name}
              </option>
            ))}
          </Select>
          {newName === null ? (
            <>
              {current && (
                <Button variant="secondary" aria-disabled={saving || undefined} onClick={() => void save(current.id, current.name)}>
                  Update profile
                </Button>
              )}
              <Button variant="secondary" aria-disabled={saving || undefined} onClick={() => setNewName("")}>
                Save as new profile
              </Button>
            </>
          ) : (
            <>
              <Input label="Profile name" value={newName} maxLength={80} autoFocus placeholder="Remote deep learning" onChange={(event) => setNewName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void save(null, newName); } }} className="w-56" />
              <Button variant="secondary" aria-disabled={saving || undefined} onClick={() => void save(null, newName)}>
                Save
              </Button>
              <Button variant="text" onClick={() => setNewName(null)}>
                Cancel
              </Button>
            </>
          )}
        </div>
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
    </>
  );
}

function DiscoveryWatcher({ jobId, onChange }: { jobId: string; onChange: (job: JobView<Result>) => void }) {
  useJob<Result>(jobId, 0, onChange);
  return null;
}
