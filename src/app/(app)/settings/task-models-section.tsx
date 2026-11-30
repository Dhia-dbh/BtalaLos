"use client";

import { useEffect, useState } from "react";

import { useTrackSave } from "@/components/save-tracker";
import { toastResult } from "@/components/toast";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { THINKING_LABELS, type ModelOption, type ThinkingEffort } from "@/lib/ai/model-options";
import { AI_TASKS, type AiTask, type TaskModel, type TaskModels } from "@/lib/ai/task-models";

import { listAiModels, saveTaskModel } from "./actions";

type ModelList = { loading: true } | { loading: false; options: ModelOption[]; problem: string | null };

const PROVIDER_MODEL = "";
const MODEL_DEFAULT = "";

/**
 * A model for each AI task, from the models the provider above offers; a
 * task left on the provider's model follows it. Each choice saves as it's made.
 */
export function TaskModelsSection({ initial, providerModel }: { initial: TaskModels; providerModel: string }) {
  const track = useTrackSave();
  const [models, setModels] = useState(initial);
  const [list, setList] = useState<ModelList>({ loading: true });

  useEffect(() => {
    let current = true;
    void listAiModels({}).then((result) => {
      if (!current) return;
      if (!result.ok) return setList({ loading: false, options: [], problem: result.error });
      const options = ("modelOptions" in result.data && result.data.modelOptions) || result.data.models.map((id) => ({ id, name: id, thinkingEfforts: [], defaultThinkingEffort: null }));
      setList({ loading: false, options, problem: result.data.problem });
    });
    return () => {
      current = false;
    };
  }, []);

  const options = list.loading ? [] : list.options;

  const choose = (task: AiTask, next: TaskModel | null) => {
    const previous = models;
    const changed = { ...models };
    if (next) changed[task] = next;
    else delete changed[task];
    setModels(changed);
    void track(saveTaskModel({ task, model: next })).then((result) => {
      if (!toastResult(result).ok) setModels(previous);
    });
  };

  return (
    <Card className="mt-5 flex flex-col gap-3">
      <h2 className="font-display text-section">Model per task</h2>
      <p className="text-sm text-muted">
        Pick a model for each task, from the provider above. A task on the provider&apos;s model follows it. Changing the provider resets these.
      </p>
      {!list.loading && list.problem && <p role="alert" className="text-sm text-error">{list.problem}</p>}
      <ul className="flex flex-col">
        {AI_TASKS.map(({ id, label }) => {
          const chosen = models[id];
          const option = chosen && options.find((entry) => entry.id === chosen.model);
          // A saved model the provider no longer lists stays selectable, so the select shows what's in effect.
          const missing = chosen && !list.loading && !option ? chosen.model : null;
          return (
            <li key={id} className="flex flex-wrap items-end gap-3 border-t border-line py-3 first:border-t-0">
              <span className="min-w-[220px] flex-1 pb-2.5 text-field">{label}</span>
              <Select
                label="Model"
                aria-label={`Model for ${label}`}
                value={chosen?.model ?? PROVIDER_MODEL}
                disabled={list.loading}
                onChange={(event) => {
                  const model = event.target.value;
                  const next = options.find((entry) => entry.id === model);
                  choose(id, model ? { model, thinkingEffort: next?.defaultThinkingEffort ?? null } : null);
                }}
              >
                <option value={PROVIDER_MODEL}>{list.loading ? "Loading models…" : `Provider's model${providerModel ? ` (${providerModel})` : ""}`}</option>
                {options.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
                {missing && <option value={missing}>{missing} · not offered now</option>}
              </Select>
              {chosen && option && option.thinkingEfforts.length > 0 && (
                <Select
                  label="Thinking"
                  aria-label={`Thinking for ${label}`}
                  value={chosen.thinkingEffort ?? MODEL_DEFAULT}
                  onChange={(event) => choose(id, { model: chosen.model, thinkingEffort: (event.target.value || null) as ThinkingEffort | null })}
                >
                  <option value={MODEL_DEFAULT}>Model default</option>
                  {option.thinkingEfforts.map((effort) => (
                    <option key={effort} value={effort}>
                      {THINKING_LABELS[effort]}
                    </option>
                  ))}
                </Select>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
