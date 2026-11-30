import { z } from "zod";

import { THINKING_EFFORTS } from "./model-options";

// A model of its own for each AI task (Settings → AI provider → Model per
// task), on the provider in effect: a small model to score postings, a
// larger one to write. A task without one uses the provider's model.

/** The AI tasks of src/lib/ai/tasks, in the order the settings list them. */
export const AI_TASKS = [
  { id: "scorePosting", label: "Score postings" },
  { id: "extractPosting", label: "Read a posting" },
  { id: "matchRequirements", label: "Match requirements to your profile" },
  { id: "tailorResume", label: "Tailor the resume" },
  { id: "writeCoverLetter", label: "Write the cover letter" },
  { id: "writeEmail", label: "Write the application email" },
  { id: "regenerateUnit", label: "Rewrite a section" },
  { id: "refineChat", label: "Refine in chat" },
  { id: "draftAnswers", label: "Answer application forms" },
  { id: "extractProfile", label: "Import a resume" },
  { id: "classifyReply", label: "Read replies" },
  { id: "draftReply", label: "Draft replies" },
  { id: "writeLinkedInNote", label: "Write LinkedIn notes" },
  { id: "writeFollowupEmail", label: "Write follow-up emails" },
] as const;

export type AiTask = (typeof AI_TASKS)[number]["id"];

const AI_TASK_IDS = AI_TASKS.map((task) => task.id) as [AiTask, ...AiTask[]];
export const aiTaskSchema = z.enum(AI_TASK_IDS);

/** A task's own model; a null effort leaves the model's default. */
export const taskModelSchema = z.object({
  model: z.string().trim().min(1).max(200),
  thinkingEffort: z.enum(THINKING_EFFORTS).nullable(),
});
export type TaskModel = z.infer<typeof taskModelSchema>;

export const taskModelsSchema = z.partialRecord(aiTaskSchema, taskModelSchema);
export type TaskModels = z.infer<typeof taskModelsSchema>;
