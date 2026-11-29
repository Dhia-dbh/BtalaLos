import { describe, expect, it } from "vitest";

import { DEFAULT_FOLLOWUP_TEMPLATES, followupRule, followupTemplate, followupTemplatesSchema, type FollowupTarget } from "./followup-template";

const job = (extra: Partial<FollowupTarget>): FollowupTarget => ({ applicationType: "JOB", location: "", mode: "", posting: null, ...extra });

describe("follow-up letter templates", () => {
  it("picks the base letter by kind of application, in the rules' order", () => {
    expect(followupRule(job({ applicationType: "PHD", location: "Tunis, Tunisia" }))).toBe("PHD");
    expect(followupRule(job({ location: "Tunis, Tunisia", mode: "Remote" }))).toBe("TUNISIA");
    expect(followupRule(job({ location: "Sfax", posting: { place: "Sfax, Tunisie", workMode: "ONSITE" } }))).toBe("TUNISIA");
    expect(followupRule(job({ location: "Berlin, Germany", mode: "Remote" }))).toBe("REMOTE");
    expect(followupRule(job({ location: "Hannover, Germany", mode: "On-site" }))).toBe("EU_ONSITE");
    expect(followupRule(job({ location: "Oslo, Norway", posting: { place: "Oslo", workMode: "HYBRID" } }))).toBe("EU_ONSITE");
    expect(followupTemplate(job({ location: "Paris, France", mode: "Hybrid" }), DEFAULT_FOLLOWUP_TEMPLATES)?.baseRef).toBe("base/jobs-eu");
  });

  it("asks when the country or work mode can't be told", () => {
    // Free-text work arrangements and towns without a country don't decide it.
    expect(followupRule(job({ location: "Munich", mode: "On-site" }))).toBeNull();
    expect(followupRule(job({ location: "Hannover, Germany", mode: "Full-time; remote-work options" }))).toBeNull();
    expect(followupRule(job({ location: "Zurich, Switzerland", mode: "On-site" }))).toBeNull();
    expect(followupRule(job({ location: "London, UK", mode: "Hybrid" }))).toBeNull();
    expect(followupTemplate(job({}), DEFAULT_FOLLOWUP_TEMPLATES)).toBeNull();
  });

  it("keeps one safe branch and letter file per rule", () => {
    expect(followupTemplatesSchema.safeParse(DEFAULT_FOLLOWUP_TEMPLATES).success).toBe(true);
    expect(followupTemplatesSchema.safeParse(DEFAULT_FOLLOWUP_TEMPLATES.slice(1)).success).toBe(false);
    expect(followupTemplatesSchema.safeParse([...DEFAULT_FOLLOWUP_TEMPLATES.slice(1), DEFAULT_FOLLOWUP_TEMPLATES[1]]).success).toBe(false);
    for (const unsafe of [{ baseRef: "--upload-pack=x" }, { baseRef: "base phd" }, { letterPath: "../letter.tex" }, { letterPath: "/etc/letter.tex" }, { letterPath: "letter.md" }])
      expect(followupTemplatesSchema.safeParse(DEFAULT_FOLLOWUP_TEMPLATES.map((template, index) => (index === 0 ? { ...template, ...unsafe } : template))).success).toBe(false);
  });
});
