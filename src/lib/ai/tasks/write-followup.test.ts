import { describe, expect, it } from "vitest";

import { demoProfile } from "@/lib/demo-profile";
import { DEFAULT_GENERATION_PROMPTS } from "@/lib/generation-prompts";

import { MockProvider } from "../providers/mock";

import type { TaskOptions } from "./index";
import { writeFollowupEmail, writeLinkedInNote, type FollowupInput } from "./write-followup";

const options: TaskOptions = { creativity: "BALANCED", strict: true, language: null };
const input: FollowupInput = {
  profile: demoProfile(),
  company: "Acme",
  role: "Data engineer",
  sentOn: "18 Nov 2026",
  brief: "Acme builds payment tools.\nStack and methods: Kafka, Python",
  contact: { name: "Jane Doe", title: "Talent partner", role: "Recruiter" },
  posting: "Data engineer at Acme. Kafka and Python.",
  facts: [],
};
const model = (answer: unknown) => new MockProvider({ reply: () => answer });
const prompt = (provider: MockProvider) => [provider.calls[0].system, ...provider.calls[0].messages.map((message) => message.content)].join("\n");

describe("writeLinkedInNote", () => {
  it("writes from the brief and the person's name and role, never an address, in one line", async () => {
    const provider = model({ note: "Hi Jane,\n  I applied for the Data engineer role.  Your Kafka work matches mine." });
    const { data } = await writeLinkedInNote(provider, input, options);
    expect(data.note).toBe("Hi Jane, I applied for the Data engineer role. Your Kafka work matches mine.");
    expect(prompt(provider)).toContain("Jane Doe, Talent partner, Recruiter");
    expect(prompt(provider)).toContain("Acme builds payment tools.");
    expect(prompt(provider)).toContain(DEFAULT_GENERATION_PROMPTS.linkedinFollowupPrompt);
    expect(prompt(provider)).not.toMatch(/@/);
  });

  it("follows the saved prompt", async () => {
    const provider = model({ note: "Hi Jane." });
    await writeLinkedInNote(provider, input, { ...options, prompts: { linkedinFollowupPrompt: "CUSTOM NOTE RULES" } as TaskOptions["prompts"] });
    expect(prompt(provider)).toContain("CUSTOM NOTE RULES");
    expect(prompt(provider)).not.toContain(DEFAULT_GENERATION_PROMPTS.linkedinFollowupPrompt);
  });

  it("refuses a note over LinkedIn's 200 characters, or an empty one", async () => {
    await expect(writeLinkedInNote(model({ note: "x".repeat(201) }), input, options)).rejects.toThrow(/201 characters, over LinkedIn's 200/);
    await expect(writeLinkedInNote(model({ note: "  " }), input, options)).rejects.toThrow(/no note/);
    expect((await writeLinkedInNote(model({ note: "x".repeat(200) }), input, options)).data.note).toHaveLength(200);
  });
});

describe("writeFollowupEmail", () => {
  it("assembles the greeting, paragraphs and sign-off with the candidate's name", async () => {
    const provider = model({ subject: " Data engineer   application ", greeting: "Dear Jane,", paragraphs: ["I applied on 18 Nov 2026.", "My CV and a letter are attached."], signOff: "Kind regards," });
    const { data } = await writeFollowupEmail(provider, input, options);
    expect(data.subject).toBe("Data engineer application");
    expect(data.body).toBe(`Dear Jane,\n\nI applied on 18 Nov 2026.\n\nMy CV and a letter are attached.\n\nKind regards,\n${input.profile.basics.name}`);
    expect(prompt(provider)).toContain("sent 18 Nov 2026");
  });

  it("refuses an empty email", async () => {
    await expect(writeFollowupEmail(model({ subject: "", greeting: "", paragraphs: [], signOff: "" }), input, options)).rejects.toThrow(/empty email/);
  });
});
