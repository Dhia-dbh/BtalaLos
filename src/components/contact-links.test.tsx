import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import { ContactLinks, type ContactLinksData } from "./contact-links";

const show = (data: ContactLinksData | null) => render(<TooltipProvider><ContactLinks data={data} /></TooltipProvider>);

describe("ContactLinks", () => {
  it("links each channel's best contact in order, each in a new tab", () => {
    show({
      status: "READY",
      applicationType: "JOB",
      best: {
        GITHUB: { name: "Sam Roe", title: "Engineering Manager", role: "LEAD_DEVELOPER", channel: "GITHUB", value: "https://github.com/samroe", check: "VERIFIED", sources: [] },
        EMAIL: { name: "Jane Doe", title: "Recruiter", role: "RECRUITER", channel: "EMAIL", value: "jane@acme.io", check: "VERIFIED", sources: ["https://acme.io/team"] },
      },
    });
    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("aria-label"))).toEqual([
      "Email: Jane Doe · Recruiter (opens in a new tab)",
      "GitHub: Sam Roe · Lead developer (opens in a new tab)",
    ]);
    expect(links[0]).toHaveAttribute("href", "https://mail.google.com/mail/?view=cm&fs=1&to=jane%40acme.io");
    expect(links[0]).toHaveAttribute("target", "_blank");
    expect(links[0]).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("says when contacts are being looked up, and shows nothing when none were found", () => {
    const { unmount } = show({ status: "RUNNING", applicationType: "JOB", best: {} });
    expect(screen.getByRole("status", { name: "Looking up contacts" })).toBeInTheDocument();
    unmount();
    const { container } = show({ status: "READY", applicationType: "PHD", best: {} });
    expect(container).toBeEmptyDOMElement();
  });
});
