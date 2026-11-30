"use client";

import { useState } from "react";

import { toastResult } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FOLLOWUP_RULE_LABELS, followupTemplateSchema, type FollowupTemplate } from "@/lib/preparation/followup-template";

import { saveFollowupTemplates } from "./actions";

/**
 * The base letter each kind of application's follow-up letter starts from
 * (company contacts): a branch of the LaTeX project and its letter file.
 */
export function FollowupTemplatesSettings({ initial }: { initial: FollowupTemplate[] }) {
  const [templates, setTemplates] = useState(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [busy, setBusy] = useState(false);
  const change = (index: number, field: "baseRef" | "letterPath", value: string) =>
    setTemplates((current) => current.map((template, at) => (at === index ? { ...template, [field]: value } : template)));
  const invalid = (field: "baseRef" | "letterPath", value: string) => !followupTemplateSchema.shape[field].safeParse(value).success;
  const valid = templates.every((template) => !invalid("baseRef", template.baseRef) && !invalid("letterPath", template.letterPath));
  const save = async () => {
    setBusy(true);
    const result = toastResult(await saveFollowupTemplates({ templates }));
    setBusy(false);
    if (result.ok) setSaved(JSON.stringify(templates));
  };
  return (
    <Card className="mt-5 flex flex-col gap-3">
      <h2 className="font-display text-section">Follow-up letters</h2>
      <p className="text-sm text-muted">
        After an application is sent, Company contacts can write a letter for that employer. It starts from the branch below for the kind of application, the first rule that fits, on a new branch of its own. Where none fits, you pick the branch.
      </p>
      <ul className="flex flex-col gap-4">
        {templates.map((template, index) => (
          <li key={template.rule} className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">{FOLLOWUP_RULE_LABELS[template.rule]}</h3>
            <div className="flex flex-wrap gap-3">
              <Input
                label="Branch"
                value={template.baseRef}
                onChange={(event) => change(index, "baseRef", event.target.value)}
                error={invalid("baseRef", template.baseRef) ? "Use a branch name, such as base/jobs." : undefined}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="w-48"
              />
              <Input
                label="Letter file"
                value={template.letterPath}
                onChange={(event) => change(index, "letterPath", event.target.value)}
                error={invalid("letterPath", template.letterPath) ? "Use a .tex file's path inside the project." : undefined}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="min-w-64 flex-1"
              />
            </div>
          </li>
        ))}
      </ul>
      <Button className="self-start" disabled={busy || !valid || JSON.stringify(templates) === saved} onClick={() => void save()}>
        {busy ? "Saving…" : "Save follow-up letters"}
      </Button>
    </Card>
  );
}
