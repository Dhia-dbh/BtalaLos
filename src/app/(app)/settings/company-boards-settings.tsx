"use client";

import { useState } from "react";

import { toastResult } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { BOARD_SYSTEMS, MAX_BOARDS, type CompanyBoard } from "@/lib/job-search/search";

import { saveCompanyBoards } from "./actions";

const asText = (boards: readonly CompanyBoard[]) => boards.map((board) => `${board.ats}:${board.slug}`).join("\n");

/** The Company boards source's watchlist: one company's board per line. */
export function CompanyBoardsSettings({ initial }: { initial: CompanyBoard[] }) {
  const [text, setText] = useState(asText(initial));
  const [saved, setSaved] = useState(asText(initial));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const result = toastResult(await saveCompanyBoards({ text }));
    setBusy(false);
    if (!result.ok) return;
    setText(asText(result.data.boards));
    setSaved(asText(result.data.boards));
  };
  return (
    <Card className="mt-5 flex flex-col gap-3">
      <h2 className="font-display text-section">Company boards</h2>
      <p className="text-sm text-muted">
        Companies whose open jobs the Company boards source reads, from their own job board. Write one per line as{" "}
        <code className="font-mono text-meta">system:name</code>, with the name from the board&apos;s address, for example{" "}
        <code className="font-mono text-meta">greenhouse:stripe</code> for boards.greenhouse.io/stripe. Systems: {BOARD_SYSTEMS.join(", ")}. Up to {MAX_BOARDS}.
      </p>
      <Textarea label="Companies to follow" rows={6} value={text} onChange={(event) => setText(event.target.value)} spellCheck={false} />
      <Button className="self-start" disabled={busy || text === saved} onClick={() => void save()}>
        {busy ? "Saving…" : "Save companies"}
      </Button>
    </Card>
  );
}
