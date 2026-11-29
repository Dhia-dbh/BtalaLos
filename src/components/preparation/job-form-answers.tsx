"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { answerLibrarySchema, splitQuestions, type LibraryAnswer } from "@/lib/application-tracking";
import { formAnswersSchema, type FormAnswer } from "@/lib/application-type";
import { copyText } from "@/lib/copy-text";
import { preparationRequest } from "./client";

type Drafted = { id: string; answer: string; unverified: string[] };

export function JobFormAnswers({ applicationId }: { applicationId: string }) {
  const [answers, setAnswers] = useState<FormAnswer[]>([]);
  const [library, setLibrary] = useState<LibraryAnswer[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [customId, setCustomId] = useState<string | null>(null);
  const [instruction, setInstruction] = useState("");
  const [pasted, setPasted] = useState("");
  const [unverified, setUnverified] = useState<Record<string, string[]>>({});
  useEffect(() => {
    let current = true;
    fetch(`/api/preparation/application?applicationId=${applicationId}`, { cache: "no-store" }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (current) { setAnswers(formAnswersSchema.parse(data.formAnswers)); setLibrary(answerLibrarySchema.parse(data.answerLibrary ?? [])); setLoaded(true); }
    }).catch((failure) => { if (current) setError(failure.message); });
    return () => { current = false; };
  }, [applicationId]);
  const update = (id: string, values: Partial<FormAnswer>) => {
    setStatus(""); setAnswers((current) => current.map((entry) => entry.id === id ? { ...entry, ...values } : entry));
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError(""); setStatus("");
    try { await work(); }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  };
  const rewrite = (entry: FormAnswer, operation: "grammar" | "reword" | "custom") => run(async () => {
    const result = await preparationRequest<{ answer: string }>("rewrite-answer", { applicationId, question: entry.question, answer: entry.answer, operation, instruction: operation === "custom" ? instruction : "" });
    update(entry.id, { answer: result.answer }); setCustomId(null); setInstruction("");
  });
  const draft = (entries: FormAnswer[]) => run(async () => {
    const result = await preparationRequest<{ answers: Drafted[] }>("draft-answers", { applicationId, questions: entries.map(({ id, question }) => ({ id, question })) });
    const byId = new Map(result.answers.map((entry) => [entry.id, entry]));
    setAnswers((current) => current.map((entry) => byId.get(entry.id)?.answer ? { ...entry, answer: byId.get(entry.id)!.answer } : entry));
    setUnverified((current) => ({ ...current, ...Object.fromEntries(result.answers.map((entry) => [entry.id, entry.unverified])) }));
    const empty = result.answers.filter((entry) => !entry.answer).length;
    setStatus(empty ? `Drafted. ${empty === 1 ? "One question needs" : `${empty} questions need`} your own answer.` : "Drafted. Review the answers, then save.");
  });
  const remember = (entry: FormAnswer) => run(async () => {
    await preparationRequest("save-to-library", { question: entry.question, answer: entry.answer });
    const same = (item: LibraryAnswer) => item.question.trim().toLowerCase() === entry.question.trim().toLowerCase();
    setLibrary((current) => current.some(same) ? current.map((item) => same(item) ? { ...item, answer: entry.answer } : item) : [...current, { id: crypto.randomUUID(), question: entry.question.trim(), answer: entry.answer }]);
    setStatus("Saved to your standard answers.");
  });
  const addQuestions = (questions: string[]) => {
    setStatus("");
    setAnswers((current) => [...current, ...questions.slice(0, 100 - current.length).map((question) => ({ id: crypto.randomUUID(), question, answer: "" }))]);
  };
  const unanswered = answers.filter((entry) => entry.question.trim() && !entry.answer.trim());
  return <section aria-label="Application form answers" className="grid gap-4 rounded-control border border-line p-4">
    <h3 className="font-medium">Application form answers</h3>
    <p className="text-sm text-muted">Keep the portal&apos;s questions and your answers here. Draft them with AI from your profile, the posting and your standard answers, then review and save.</p>
    {error && <p role="alert">{error}</p>}
    {status && <p role="status">{status}</p>}
    <div className="grid gap-2">
      <Textarea label="Paste questions, one per line" rows={3} value={pasted} maxLength={20000} onChange={(event) => setPasted(event.target.value)} />
      <div><Button variant="secondary" disabled={busy || !loaded || !splitQuestions(pasted).length || answers.length >= 100} onClick={() => { addQuestions(splitQuestions(pasted)); setPasted(""); }}>Add pasted questions</Button></div>
    </div>
    {answers.map((entry, index) => <fieldset key={entry.id} disabled={busy} className="grid gap-3 border-b border-line pb-4">
      <legend className="mb-2 text-sm font-medium">Question {index + 1}</legend>
      <Textarea label={`Question ${index + 1}`} value={entry.question} maxLength={4000} onChange={(event) => update(entry.id, { question: event.target.value })} />
      {library.length > 0 && <Select label={`Standard answer for question ${index + 1}`} value="" onChange={(event) => { const chosen = library.find((item) => item.id === event.target.value); if (chosen) update(entry.id, { answer: chosen.answer }); }}>
        <option value="">Insert a standard answer…</option>
        {library.map((item) => <option key={item.id} value={item.id}>{item.question.slice(0, 80) || "Untitled"}</option>)}
      </Select>}
      <Textarea label={`Answer ${index + 1}`} value={entry.answer} maxLength={20000} onChange={(event) => update(entry.id, { answer: event.target.value })} />
      {(unverified[entry.id]?.length ?? 0) > 0 && <p className="text-sm text-error">Check before submitting, not found in your profile or the posting: {unverified[entry.id].join(", ")}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={!entry.question.trim()} onClick={() => void draft([entry])}>Draft with AI</Button>
        <Button variant="secondary" disabled={!entry.answer} onClick={() => void rewrite(entry, "grammar")}>Correct grammatically</Button>
        <Button variant="secondary" disabled={!entry.answer} onClick={() => void rewrite(entry, "reword")}>Reword and improve</Button>
        <Button variant="secondary" disabled={!entry.answer} onClick={() => { setCustomId(entry.id); setInstruction(""); }}>Custom instruction</Button>
        <Button variant="secondary" disabled={!entry.answer} onClick={() => void copyText(entry.answer).then((copied) => setStatus(copied ? `Answer ${index + 1} copied.` : "Couldn't copy. Select the answer and copy it yourself."))}>Copy answer</Button>
        <Button variant="secondary" disabled={!entry.question.trim() || !entry.answer.trim()} onClick={() => void remember(entry)}>Save as standard answer</Button>
        <Button variant="text" onClick={() => { setAnswers((current) => current.filter((answer) => answer.id !== entry.id)); setStatus(""); }}>Remove question {index + 1}</Button>
      </div>
      {customId === entry.id && <div className="grid gap-2"><Textarea label={`Instruction for answer ${index + 1}`} value={instruction} maxLength={4000} onChange={(event) => setInstruction(event.target.value)} /><Button disabled={!instruction.trim()} onClick={() => void rewrite(entry, "custom")}>Apply instruction</Button><Button variant="text" onClick={() => setCustomId(null)}>Cancel instruction</Button></div>}
    </fieldset>)}
    <div className="flex flex-wrap gap-3">
      <Button disabled={busy || !loaded || answers.length >= 100} variant="secondary" onClick={() => addQuestions([""])}>Add question</Button>
      <Button disabled={busy || !loaded || unanswered.length === 0} variant="secondary" onClick={() => void draft(unanswered)}>Draft empty answers with AI</Button>
      <Button disabled={busy || !loaded} onClick={() => run(async () => { await preparationRequest("form-answers", { applicationId, answers }); setStatus("Answers saved."); })}>{busy ? "Working…" : "Save answers"}</Button>
    </div>
  </section>;
}
