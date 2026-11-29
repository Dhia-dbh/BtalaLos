import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { JobFormAnswers } from "./job-form-answers";
import { preparationRequest } from "./client";
vi.mock("./client", () => ({ preparationRequest: vi.fn() }));
it("loads saved answers and applies grammar, reword and custom edits only to the selected answer", async () => {
  const answers = [{ id: "a", question: "Why?", answer: "Original A" }, { id: "b", question: "Experience?", answer: "Original B" }];
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ formAnswers: answers })));
  vi.mocked(preparationRequest).mockImplementation(async (action, input) => action === "rewrite-answer" ? { answer: `${(input as { operation: string }).operation} result` } : { ok: true });
  const user = userEvent.setup();
  render(<JobFormAnswers applicationId="job1" />);
  await screen.findByDisplayValue("Original B");
  const group = within(screen.getByRole("group", { name: "Question 2" }));
  await user.click(group.getByRole("button", { name: "Correct grammatically" }));
  expect(screen.getByLabelText("Answer 2")).toHaveValue("grammar result");
  expect(screen.getByLabelText("Answer 1")).toHaveValue("Original A");
  await user.click(group.getByRole("button", { name: "Reword and improve" }));
  expect(screen.getByLabelText("Answer 2")).toHaveValue("reword result");
  await user.click(group.getByRole("button", { name: "Custom instruction" }));
  await user.type(screen.getByLabelText("Instruction for answer 2"), "Make it shorter");
  await user.click(group.getByRole("button", { name: "Apply instruction" }));
  await waitFor(() => expect(screen.getByLabelText("Answer 2")).toHaveValue("custom result"));
  await user.click(screen.getByRole("button", { name: "Save answers" }));
  expect(preparationRequest).toHaveBeenLastCalledWith("form-answers", { applicationId: "job1", answers: [answers[0], { ...answers[1], answer: "custom result" }] });
});

it("adds pasted questions, drafts the empty ones with AI, inserts and saves standard answers", async () => {
  const library = [{ id: "l1", question: "Notice period?", answer: "Three months." }];
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ formAnswers: [], answerLibrary: library })));
  vi.mocked(preparationRequest).mockReset().mockImplementation(async (action, input) => {
    if (action !== "draft-answers") return { ok: true };
    const [first, second] = (input as { questions: { id: string }[] }).questions;
    return { answers: [{ id: first.id, answer: "Because of the design system.", unverified: ["Initech"] }, { id: second.id, answer: "", unverified: [] }] };
  });
  const user = userEvent.setup();
  render(<JobFormAnswers applicationId="job1" />);
  await user.type(await screen.findByLabelText("Paste questions, one per line"), "1. Why us?{enter}- Expected salary?");
  await user.click(screen.getByRole("button", { name: "Add pasted questions" }));
  expect(screen.getByLabelText("Question 1")).toHaveValue("Why us?");
  expect(screen.getByLabelText("Question 2")).toHaveValue("Expected salary?");

  await user.click(screen.getByRole("button", { name: "Draft empty answers with AI" }));
  expect(await screen.findByLabelText("Answer 1")).toHaveValue("Because of the design system.");
  expect(screen.getByLabelText("Answer 2")).toHaveValue("");
  expect(screen.getByText(/not found in your profile or the posting: Initech/)).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("One question needs your own answer.");

  await user.selectOptions(screen.getByLabelText("Standard answer for question 2"), "l1");
  expect(screen.getByLabelText("Answer 2")).toHaveValue("Three months.");
  await user.click(within(screen.getByRole("group", { name: "Question 1" })).getByRole("button", { name: "Save as standard answer" }));
  expect(preparationRequest).toHaveBeenLastCalledWith("save-to-library", { question: "Why us?", answer: "Because of the design system." });
});
