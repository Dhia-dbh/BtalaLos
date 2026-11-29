import "server-only";

import { AiError } from "@/lib/ai/errors";
import { workerOperation } from "@/lib/preparation/worker";
import { loadSettings } from "@/lib/settings-data";

// The research agent, through the worker or host companion. Calls run one at
// a time here: the worker runs them one after another anyway, and waiting
// here keeps the wait out of each operation's 920 s budget. Never put the
// applicant's profile in a research prompt.

let slot: Promise<unknown> = Promise.resolve();

/** Asks the research agent `prompt` for JSON in `schema`. `key` names this run: the same key and input return the stored answer. */
export async function hostResearch<T>(schema: Record<string, unknown>, prompt: string, key: string, signal?: AbortSignal): Promise<T> {
  const { researchAi } = await loadSettings();
  const run = slot.then(() => {
    signal?.throwIfAborted();
    return workerOperation<T>(`research-${key}`, { kind: "research", ...researchAi, prompt, schema }, signal);
  });
  slot = run.catch(() => {});
  try {
    return await run;
  } catch (error) {
    if (error instanceof AiError) throw new AiError(error.kind, `The research agent stopped: ${error.message}`);
    throw error;
  }
}
