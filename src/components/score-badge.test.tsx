import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ScoreRing, scoreColor } from "./score-badge";

describe("ScoreRing", () => {
  it("colours each band", () => {
    expect([86, 85, 75, 74, 65, 64, 60, 59].map(scoreColor)).toEqual([
      "var(--color-score-top)",
      "var(--color-score-good)",
      "var(--color-score-good)",
      "var(--color-score-fair)",
      "var(--color-score-fair)",
      "var(--color-score-low)",
      "var(--color-score-low)",
      "var(--color-score-poor)",
    ]);
  });

  it("shows the score out of 100, with its band's colour and no glow", () => {
    render(<ScoreRing score={90} />);
    expect(screen.getByRole("img", { name: "Score 90 of 100" })).toHaveTextContent("90");
    expect(screen.getByRole("img").style.filter).toBe("");
    expect([...screen.getByRole("img").querySelectorAll("circle")].find((circle) => circle.hasAttribute("stroke"))).toHaveAttribute("stroke", "var(--color-score-top)");
  });
});
