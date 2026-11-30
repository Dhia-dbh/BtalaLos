"use client";

import { useState } from "react";

import { toastResult } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { DiscoveryBoard, ResearchAi, TitleRules } from "@/lib/research/types";

import { saveResearchSettings } from "./actions";

const boardsText = (boards: DiscoveryBoard[]) => boards.map((board) => `${board.name} | ${board.url}`).join("\n");
const words = (list: string[]) => list.join(", ");

/**
 * The research agent: the host CLI that searches job boards (Find jobs → Ask
 * the agent) and researches companies and their people after you apply.
 */
export function ResearchSettings({ initial }: { initial: { ai: ResearchAi; boards: DiscoveryBoard[]; rules: TitleRules; afterApplying: boolean } }) {
  const [ai, setAi] = useState(initial.ai);
  const [afterApplying, setAfterApplying] = useState(initial.afterApplying);
  const [boards, setBoards] = useState(boardsText(initial.boards));
  const [include, setInclude] = useState(words(initial.rules.include));
  const [exclude, setExclude] = useState(words(initial.rules.exclude));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const result = toastResult(await saveResearchSettings({ ai, boards, include, exclude, afterApplying }));
    setBusy(false);
    if (result.ok) setBoards(boardsText(result.data.boards));
  };
  return (
    <Card className="mt-5 flex flex-col gap-3">
      <h2 className="font-display text-section">Research agent</h2>
      <p className="text-sm text-muted">
        Claude Code or Codex on the host, with web search and page reading only: no commands, files or LinkedIn pages. It searches the boards below when you ask it in Find jobs, and looks up the company and its people after you apply. It never sees your profile. It uses your CLI subscription.
      </p>
      <div className="flex flex-wrap gap-3">
        <Select label="Command-line tool" value={ai.provider} onChange={(event) => setAi({ ...ai, provider: event.target.value as ResearchAi["provider"], model: event.target.value === "claude" ? "sonnet" : ai.model })}>
          <option value="claude">Claude Code</option>
          <option value="codex">Codex</option>
        </Select>
        <Input label="Model" value={ai.model} onChange={(event) => setAi({ ...ai, model: event.target.value })} hint={ai.provider === "claude" ? "sonnet, opus or haiku" : "A model your Codex account offers"} className="w-56" />
        <Select label="Effort" value={ai.effort} onChange={(event) => setAi({ ...ai, effort: event.target.value as ResearchAi["effort"] })}>
          {(["minimal", "low", "medium", "high", "xhigh"] as const).map((effort) => (
            <option key={effort} value={effort}>
              {effort}
            </option>
          ))}
        </Select>
      </div>
      <Checkbox
        label="Research the company and its people after each application is sent"
        hint="Finds the recruiters, talent acquisition, the team's lead and the CEO, with work email, LinkedIn and GitHub, for the icons on Applications."
        checked={afterApplying}
        onChange={(event) => setAfterApplying(event.target.checked)}
      />
      <Textarea label="Job boards" hint="One per line: name | search page address, with {keywords} where the search words go. Never LinkedIn." rows={8} value={boards} onChange={(event) => setBoards(event.target.value)} spellCheck={false} />
      <Input label="Titles must have one of" hint="Comma-separated; empty for any title" value={include} onChange={(event) => setInclude(event.target.value)} />
      <Input label="Titles must not have" hint="Comma-separated" value={exclude} onChange={(event) => setExclude(event.target.value)} />
      <Button className="self-start" disabled={busy} onClick={() => void save()}>
        {busy ? "Saving…" : "Save research settings"}
      </Button>
    </Card>
  );
}
