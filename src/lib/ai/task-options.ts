import "server-only";

import type { ApplicationType } from "@/lib/application-type";
import { generationPrompts, promptsForApplication } from "@/lib/generation-prompts";
import { maxPages } from "@/lib/settings";
import { loadSettings } from "@/lib/settings-data";

import type { TaskOptions } from "./tasks";

/** The AI behaviour saved in Settings (SET-3, SET-4, SET-7, SET-9), for running a task. */
export async function loadTaskOptions(applicationType: ApplicationType = "PHD"): Promise<Omit<TaskOptions, "signal">> {
  const settings = await loadSettings();
  const { creativity, strict, docLanguage, pageLimit } = settings;
  return { searchInterests: settings.searchInterests, creativity, strict, language: docLanguage, maxPages: maxPages(pageLimit), prompts: promptsForApplication(generationPrompts(settings), applicationType) };
}
