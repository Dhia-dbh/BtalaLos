import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { ContactsView } from "@/lib/company-research/followup";

import { CompanyFollowup } from "./company-followup";

const contact = (extra: Partial<ContactsView["contacts"][number]>): ContactsView["contacts"][number] => ({
  id: "c", name: "Jane Doe", title: "Talent partner", role: "RECRUITER", channel: "EMAIL", value: "jane.doe@acme.io", check: "VERIFIED", sources: [], patternFrom: "", selected: false, ...extra,
});
const view = (extra: Partial<ContactsView> = {}, followup: Partial<ContactsView["followup"]> = {}): ContactsView => ({
  applicationType: "JOB", status: "READY", error: null, website: "https://acme.io", researchedAt: null, linkedinNote: "", followupEmail: null,
  brief: { summary: "Acme builds tools.", products: [], teams: [], stack: [], values: [], sources: [] },
  contacts: [
    contact({ id: "email" }),
    contact({ id: "guess", name: "Sam Roe", title: "CEO", role: "CEO", value: "sam.roe@acme.io", check: "GUESSED", patternFrom: "jane.doe@acme.io" }),
    contact({ id: "in", channel: "LINKEDIN", value: "https://www.linkedin.com/in/janedoe/", check: "CITED" }),
  ],
  ...extra,
  followup: { documentMode: "LATEX", hasCv: true, nativeLetter: false, latex: { versions: [], run: null, base: { baseRef: "base/jobs-eu", letterPath: "letter.tex" }, branches: ["base/jobs", "base/jobs-eu"] }, ...followup },
});
const show = (data: ContactsView, act = vi.fn(async () => true), busy: string | null = null) => {
  render(<CompanyFollowup applicationId="app1" view={data} busy={busy} act={act} unverified={{}} error={null} />);
  return act;
};

describe("CompanyFollowup", () => {
  it("writes a LinkedIn note to the profile's owner and counts it against LinkedIn's limit", async () => {
    const act = show(view({ linkedinNote: "Hi Jane, I applied for the Data engineer role." }));
    const note = screen.getByRole("region", { name: "LinkedIn note" });
    expect(note).toHaveTextContent("To Jane Doe · Recruiter");
    expect(screen.getByRole("link", { name: /^Open LinkedIn profile ?\(opens in a new tab\)$/ })).toHaveAttribute("href", "https://www.linkedin.com/in/janedoe/");
    expect(screen.getByText("46 of 200 characters")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Write again" }));
    expect(act).toHaveBeenCalledWith("linkedin-note", { contactId: "in" });

    await userEvent.setup().type(screen.getByRole("textbox", { name: "Note" }), "x".repeat(160));
    expect(screen.getByText("LinkedIn takes at most 200 characters. Remove 6.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy note" })).toHaveAttribute("aria-disabled", "true");
  });

  it("starts a LaTeX letter from the rule's branch", async () => {
    const act = show(view());
    expect(screen.getByRole("region", { name: "Letter for this employer" })).toHaveTextContent("from base/jobs-eu (letter.tex)");
    await userEvent.setup().click(screen.getByRole("button", { name: "Write letter" }));
    expect(act).toHaveBeenCalledWith("followup-letter", { instructions: "" });
  });

  it("lets you pick the branch when no rule decides", async () => {
    const act = show(view({}, { latex: { versions: [], run: null, base: null, branches: ["base/jobs", "base/jobs-eu"] } }));
    const write = screen.getByRole("button", { name: "Write letter" });
    expect(write).toHaveAttribute("aria-disabled", "true");
    await userEvent.setup().selectOptions(screen.getByRole("combobox", { name: "Start from" }), "base/jobs");
    await userEvent.setup().click(write);
    expect(act).toHaveBeenCalledWith("followup-letter", { instructions: "", baseRef: "base/jobs" });
  });

  it("lists the versions with their commits and refines with instructions only", async () => {
    const versions = [
      { id: "v2", version: 2, pages: 1, commit: "abcdef1234567", createdAt: "2026-11-29T10:00:00.000Z" },
      { id: "v1", version: 1, pages: 1, commit: "1234567abcdef", createdAt: "2026-11-28T10:00:00.000Z" },
    ];
    const act = show(view({}, { latex: { versions, run: { status: "READY", error: null }, base: { baseRef: "base/jobs-eu", letterPath: "letter.tex" }, branches: [] } }));
    expect(screen.getByRole("list", { name: "Letter versions" })).toHaveTextContent(/Version 2commit abcdef1 · 1 page/);
    expect(screen.getAllByRole("link", { name: /^View ?\(opens in a new tab\)$/ })[0]).toHaveAttribute("href", "/api/artifacts/v2?inline=1");
    const refine = screen.getByRole("button", { name: "Refine letter" });
    expect(refine).toHaveAttribute("aria-disabled", "true");
    await userEvent.setup().type(screen.getByRole("textbox", { name: "What to change" }), "Shorter opening.");
    await userEvent.setup().click(refine);
    expect(act).toHaveBeenCalledWith("followup-letter", { instructions: "Shorter opening." });
  });

  it("sends the edited email to the chosen address, only with the letter written, and says it waits for review", async () => {
    const email = { subject: "Data engineer application", body: "Dear Jane," };
    const { unmount } = render(<CompanyFollowup applicationId="app1" view={view({ followupEmail: email })} busy={null} act={vi.fn(async () => true)} unverified={{}} error={null} />);
    expect(screen.getByText("Write the letter for this employer first: it goes with the email.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send for review" })).toHaveAttribute("aria-disabled", "true");
    unmount();

    const act = show(view({ followupEmail: email }, { documentMode: "NATIVE", nativeLetter: true, latex: null }));
    const user = userEvent.setup();
    await user.selectOptions(screen.getByRole("combobox", { name: "To" }), "guess");
    expect(screen.getByRole("option", { name: "Sam Roe · CEO · Guessed" })).toHaveProperty("selected", true);
    await user.type(screen.getByRole("textbox", { name: "Subject" }), " (follow-up)");
    expect(screen.getByRole("region", { name: "Follow-up email" })).toHaveTextContent("Attached: CV, Letter for this employer");
    await user.click(screen.getByRole("button", { name: "Send for review" }));
    expect(act).toHaveBeenCalledWith("send-followup", { contactId: "guess", subject: "Data engineer application (follow-up)", body: "Dear Jane," });
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for your review in Automation");
    expect(screen.getByRole("link", { name: /^View letter ?\(opens in a new tab\)$/ })).toHaveAttribute("href", "/print/followup/app1");
  });
});
