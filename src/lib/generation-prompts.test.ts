import { describe, expect, it } from "vitest";
import { DEFAULT_GENERATION_PROMPTS, generationPrompts, promptsForApplication } from "./generation-prompts";

describe("application-specific generation prompts", () => {
  it("preserves customized PhD instructions and selects independent job instructions", () => {
    const saved = { ...DEFAULT_GENERATION_PROMPTS, latexLetterPrompt: "Preserve my EEG template.", jobLatexLetterPrompt: "Use my job cover letter." };
    expect(promptsForApplication(saved, "PHD").latexLetterPrompt).toBe("Preserve my EEG template.");
    expect(promptsForApplication(saved, "JOB").latexLetterPrompt).toBe("Use my job cover letter.");
    expect(saved.latexLetterPrompt).toBe("Preserve my EEG template.");
  });
  it("initializes job settings independently when an existing installation has only PhD prompts", () => {
    const saved = { cvPrompt: "CV", letterPrompt: "PhD letter", emailPrompt: "PhD email", latexCvPrompt: "CV", latexLetterPrompt: "PhD LaTeX", latexEmailPrompt: "PhD email" };
    const resolved = generationPrompts(saved);
    expect(promptsForApplication(resolved, "JOB").letterPrompt).toBe(DEFAULT_GENERATION_PROMPTS.jobLetterPrompt);
    expect(promptsForApplication(resolved, "PHD").letterPrompt).toBe("PhD letter");
  });
});
