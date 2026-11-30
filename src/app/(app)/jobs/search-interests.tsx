"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { toastResult } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

import { saveSearchInterests } from "./actions";

/** What scoring weighs besides the profile; saving clears old scores. */
export function SearchInterests({ initial }: { initial: string }) {
  const [text, setText] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const save = async () => {
    setBusy(true);
    const result = toastResult(await saveSearchInterests({ text }));
    setBusy(false);
    if (!result.ok) return;
    setSaved(text);
    router.refresh();
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        Scoring uses your Btalalos profile and these interests, not your LaTeX CV. Interests guide relevance; they never count as experience. Saving clears old scores.
      </p>
      <Textarea
        label="Search interests"
        rows={4}
        maxLength={6000}
        value={text}
        onChange={(event) => setText(event.target.value)}
        hint="Roles, PhD topics, places you prefer, and what to avoid."
      />
      <Button className="self-start" disabled={busy || text === saved} onClick={() => void save()}>
        {busy ? "Saving…" : "Save and clear old scores"}
      </Button>
    </div>
  );
}
