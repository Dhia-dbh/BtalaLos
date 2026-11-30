"use client";

import { useState } from "react";

import { useTrackSave } from "@/components/save-tracker";
import { toastResult } from "@/components/toast";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";

import { saveScoreFilterMin } from "./actions";

const MIN_SCORES = [0, 50, 55, 60, 65, 70, 75, 80, 85];

/** Find jobs' score filter: postings scored lower move to the Filtered tab. Saves when picked. */
export function ScoreFilterSettings({ initial }: { initial: number }) {
  const track = useTrackSave();
  const [min, setMin] = useState(initial);

  const choose = (next: number) => {
    const previous = min;
    setMin(next);
    void track(saveScoreFilterMin({ scoreFilterMin: next })).then((result) => {
      if (!toastResult(result).ok) setMin(previous);
    });
  };

  return (
    <Card className="mt-5 flex flex-col gap-3">
      <h2 className="font-display text-section">Score filter</h2>
      <Select
        label="Filter out postings scored below"
        hint="They move from your searches to the Filtered tab in Find jobs. Nothing is deleted. 0 turns the filter off."
        value={String(min)}
        onChange={(event) => choose(Number(event.target.value))}
      >
        {[...new Set([...MIN_SCORES, min])].sort((a, b) => a - b).map((score) => (
          <option key={score} value={score}>
            {score === 0 ? "Off" : `${score} of 100`}
          </option>
        ))}
      </Select>
    </Card>
  );
}
