import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { listAiModels, saveTaskModel } from "./actions";
import { TaskModelsSection } from "./task-models-section";

vi.mock("./actions", () => ({ listAiModels: vi.fn(), saveTaskModel: vi.fn() }));
vi.mock("@/components/toast", () => ({ toastResult: (result: unknown) => result }));

const option = (id: string, thinkingEfforts: string[] = []) => ({ id, name: `Claude ${id}`, thinkingEfforts, defaultThinkingEffort: thinkingEfforts[0] ?? null });

beforeEach(() => {
  vi.mocked(saveTaskModel).mockReset().mockResolvedValue({ ok: true, data: null });
  vi.mocked(listAiModels).mockReset().mockResolvedValue({ ok: true, data: { models: ["haiku", "sonnet"], modelOptions: [option("haiku", ["low", "high"]), option("sonnet")], problem: null } } as never);
});

it("picks a model and its thinking for a task, or the provider's model again", async () => {
  render(<TaskModelsSection initial={{}} providerModel="sonnet" />);
  const scoring = screen.getByRole("combobox", { name: "Model for Score postings" });
  await screen.findAllByRole("option", { name: "Claude haiku" });
  expect(scoring).toHaveValue("");
  expect(screen.getAllByRole("option", { name: "Provider's model (sonnet)" })).toHaveLength(14);

  await userEvent.selectOptions(scoring, "haiku");
  expect(saveTaskModel).toHaveBeenLastCalledWith({ task: "scorePosting", model: { model: "haiku", thinkingEffort: "low" } });
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Thinking for Score postings" }), "");
  expect(saveTaskModel).toHaveBeenLastCalledWith({ task: "scorePosting", model: { model: "haiku", thinkingEffort: null } });

  await userEvent.selectOptions(scoring, "");
  expect(saveTaskModel).toHaveBeenLastCalledWith({ task: "scorePosting", model: null });
  expect(screen.queryByRole("combobox", { name: "Thinking for Score postings" })).not.toBeInTheDocument();
});

it("keeps a saved model the provider no longer offers", async () => {
  render(<TaskModelsSection initial={{ writeCoverLetter: { model: "opus", thinkingEffort: null } }} providerModel="sonnet" />);
  expect(await screen.findByRole("option", { name: "opus · not offered now" })).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Model for Write the cover letter" })).toHaveValue("opus");
});
