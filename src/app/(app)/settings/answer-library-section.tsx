"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { toastResult } from "@/components/toast";
import type { LibraryAnswer } from "@/lib/application-tracking";
import { saveAnswerLibrary } from "./actions";
import { SettingsSectionIntro } from "./settings-screen";

export function AnswerLibrarySection({ initial }: { initial: LibraryAnswer[] }) {
  const [answers, setAnswers] = useState(initial);
  const [busy, setBusy] = useState(false);
  const update = (id: string, values: Partial<LibraryAnswer>) => setAnswers((current) => current.map((entry) => entry.id === id ? { ...entry, ...values } : entry));
  return <>
    <SettingsSectionIntro title="Application answers">Standard answers to questions application portals ask again and again: salary expectations, notice period, work permit, why this field. You can insert them into an application&apos;s form answers, and AI drafts reuse them.</SettingsSectionIntro>
    <Card className="flex flex-col gap-4">
      {answers.length === 0 && <p className="text-sm text-muted">No standard answers yet. Add one here, or use “Save as standard answer” on an application&apos;s form answers.</p>}
      {answers.map((entry, index) => <fieldset key={entry.id} disabled={busy} className="grid gap-3 border-b border-line pb-4">
        <legend className="mb-2 text-sm font-medium">Standard answer {index + 1}</legend>
        <Textarea label={`Question ${index + 1}`} rows={2} value={entry.question} maxLength={4000} onChange={(event) => update(entry.id, { question: event.target.value })} />
        <Textarea label={`Answer ${index + 1}`} value={entry.answer} maxLength={20000} onChange={(event) => update(entry.id, { answer: event.target.value })} />
        <div><Button variant="text" onClick={() => setAnswers((current) => current.filter((item) => item.id !== entry.id))}>Remove standard answer {index + 1}</Button></div>
      </fieldset>)}
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" disabled={busy || answers.length >= 200} onClick={() => setAnswers((current) => [...current, { id: crypto.randomUUID(), question: "", answer: "" }])}>Add standard answer</Button>
        <Button disabled={busy} onClick={async () => {
          setBusy(true);
          const result = toastResult(await saveAnswerLibrary({ answers }));
          if (result.ok) setAnswers((current) => current.filter((entry) => entry.question.trim() || entry.answer.trim()));
          setBusy(false);
        }}>{busy ? "Saving…" : "Save standard answers"}</Button>
      </div>
    </Card>
  </>;
}
