"use client";

import { useState } from "react";

import { SavedIndicator } from "@/components/saved-indicator";
import { useTrackSave } from "@/components/save-tracker";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAutosave } from "@/hooks/use-autosave";
import { AUTOMATION_PROMPT_KEYS, JOB_PROMPT_KEYS, DEFAULT_GENERATION_PROMPTS, MAX_PROMPT_LENGTH, type GenerationPromptKey, type GenerationPrompts } from "@/lib/generation-prompts";

import { saveGenerationPrompt, savePhdPageLimits } from "./actions";
import { SettingsSectionIntro } from "./settings-screen";

const EDITORS = [
  { label: "CV prompt", native: "cvPrompt", latex: "latexCvPrompt" },
  { label: "Motivation letter prompt", native: "letterPrompt", latex: "latexLetterPrompt" },
  { label: "Email draft prompt", native: "emailPrompt", latex: "latexEmailPrompt" },
] as const;

export function PromptsSection({ initial, initialMode, nativeRules, latexRules, phdCvPageLimit = 1, phdLetterPageLimit = 2 }: {
  initial: GenerationPrompts;
  initialMode: "NATIVE" | "LATEX";
  nativeRules: string;
  latexRules: string;
  phdCvPageLimit?: number;
  phdLetterPageLimit?: number;
}) {
  const [applicationType, setApplicationType] = useState<"PHD" | "JOB">("PHD");
  const [mode, setMode] = useState(initialMode);
  const [prompts, setPrompts] = useState(initial);

  return (
    <>
      <SettingsSectionIntro title="Generation prompts">
        Read and edit the instructions for your CV, motivation letter and email draft. Changes save automatically and apply to future generation. Existing documents stay as they are.
      </SettingsSectionIntro>
      <SegmentedControl aria-label="Application type" options={[{ value: "PHD", label: "PhD" }, { value: "JOB", label: "Job" }]} value={applicationType} onValueChange={setApplicationType} />
      <p className="text-sm text-muted">Existing custom prompts are preserved under PhD. Job applications have independent instructions and keep the CV unchanged.</p>
      <SegmentedControl
        aria-label="Document mode"
        options={[{ value: "NATIVE", label: "Built-in editor" }, { value: "LATEX", label: "LaTeX preparation" }]}
        value={mode}
        onValueChange={setMode}
      />
      <p className="text-sm text-muted">
        Profile information, job details and application notes are supplied automatically. Other relevant information from your profile is used when it helps with the job.
        {mode === "LATEX" && " LaTeX preparation also receives your source files and selected context documents. CV and letter instructions are sent together, each labelled for its document."}
      </p>
      {applicationType === "PHD" && mode === "LATEX" && <PhdPageLimits initial={{ phdCvPageLimit, phdLetterPageLimit }} />}
      {EDITORS.map((editor) => {
        const baseKey = mode === "NATIVE" ? editor.native : editor.latex;
        const promptKey = applicationType === "JOB" ? JOB_PROMPT_KEYS[baseKey] : baseKey;
        return (
          <PromptEditor
            key={promptKey}
            promptKey={promptKey}
            label={editor.label}
            value={prompts[promptKey] ?? DEFAULT_GENERATION_PROMPTS[promptKey]}
            onChange={(text) => setPrompts((current) => ({ ...current, [promptKey]: text }))}
          />
        );
      })}
      <p className="text-sm font-medium">Shared automation instructions (LinkedIn follow-up is job-only)</p>
      {AUTOMATION_PROMPT_KEYS.map((key) => <PromptEditor key={key} promptKey={key} label={({ routingPrompt: "Application routing prompt", browserPrompt: "Browser exploration and filling prompt", classificationPrompt: "Email classification prompt", replyPrompt: "Reply generation prompt", outreachPrompt: "Recruiter outreach prompt", linkedinFollowupPrompt: "LinkedIn connection note prompt" })[key]} value={prompts[key] ?? DEFAULT_GENERATION_PROMPTS[key]} onChange={(text) => setPrompts((current) => ({ ...current, [key]: text }))} />)}
      <details className="rounded-panel border border-line bg-card p-5 text-sm">
        <summary className="cursor-pointer font-medium">Rules added automatically</summary>
        <p className="mt-3 text-muted">These rules and the required output format are added separately to the editable instructions.</p>
        <pre className="mt-3 whitespace-pre-wrap font-sans leading-relaxed text-muted">{mode === "NATIVE" ? nativeRules : latexRules}</pre>
      </details>
    </>
  );
}

function PromptEditor({ promptKey, label, value, onChange }: {
  promptKey: GenerationPromptKey;
  label: string;
  value: string;
  onChange: (text: string) => void;
}) {
  const track = useTrackSave();
  const { status, savedAt, flush } = useAutosave(value, (text) => track(saveGenerationPrompt({ key: promptKey, text })));

  return (
    <Card className="flex flex-col gap-3">
      <Textarea
        label={label}
        rows={12}
        maxLength={MAX_PROMPT_LENGTH}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={flush}
        hint="Describe the content, tone, length and emphasis you want. Keep the output fields required by the default prompt."
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="secondary" size="sm" disabled={value === DEFAULT_GENERATION_PROMPTS[promptKey]} onClick={() => onChange(DEFAULT_GENERATION_PROMPTS[promptKey])}>
          Restore default
        </Button>
        <SavedIndicator status={status} savedAt={savedAt} />
      </div>
    </Card>
  );
}

function PhdPageLimits({ initial }: { initial: { phdCvPageLimit: number; phdLetterPageLimit: number } }) {
  const [limits, setLimits] = useState(initial);
  const track = useTrackSave();
  const { status, savedAt, flush } = useAutosave(limits, (value) => track(savePhdPageLimits(value)));
  return <Card className="flex flex-col gap-3"><p className="text-sm text-muted">PhD document limits apply to new preparation runs. Set the advertised limit before preparing an application; no fonts or margins are reduced.</p>{(["phdCvPageLimit", "phdLetterPageLimit"] as const).map((key) => <Input key={key} label={key === "phdCvPageLimit" ? "PhD CV maximum pages" : "PhD letter maximum pages"} type="number" min={1} max={10} value={limits[key]} onChange={(event) => { const value = Number(event.target.value); if (Number.isInteger(value) && value >= 1 && value <= 10) setLimits({ ...limits, [key]: value }); }} onBlur={flush} />)}<SavedIndicator status={status} savedAt={savedAt} /></Card>;
}
