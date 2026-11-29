import { describe, expect, it } from "vitest";

import { answerLibrarySchema, splitQuestions, submissionSchema } from "./application-tracking";

describe("splitQuestions", () => {
  it("takes one question per line without list markers or blank lines", () => {
    expect(splitQuestions("1. Why us?\n\n- What is your notice period?\r\n• Salary expectations\n  2) Work permit?  \n")).toEqual([
      "Why us?",
      "What is your notice period?",
      "Salary expectations",
      "Work permit?",
    ]);
  });

  it("keeps numbers that aren't list markers", () => {
    expect(splitQuestions("3D modelling experience?\n2024 projects?")).toEqual(["3D modelling experience?", "2024 projects?"]);
  });
});

describe("submissionSchema", () => {
  it("accepts a portal with its link and account, or no link", () => {
    expect(submissionSchema.parse({ channel: "PORTAL", url: "https://jobs.example.com/apply/1", account: " me@example.com " })).toEqual({ channel: "PORTAL", url: "https://jobs.example.com/apply/1", account: "me@example.com" });
    expect(submissionSchema.parse({ channel: "OTHER", url: "", account: "" }).url).toBe("");
  });

  it("refuses links that aren't web addresses", () => {
    expect(submissionSchema.safeParse({ channel: "PORTAL", url: "javascript:alert(1)", account: "" }).success).toBe(false);
  });
});

describe("answerLibrarySchema", () => {
  it("holds at most 200 standard answers", () => {
    const entries = Array.from({ length: 201 }, (_, index) => ({ id: String(index), question: "Q", answer: "A" }));
    expect(answerLibrarySchema.safeParse(entries).success).toBe(false);
    expect(answerLibrarySchema.safeParse(entries.slice(0, 200)).success).toBe(true);
  });
});
