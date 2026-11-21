import { describe, expect, it } from "vitest";
import { linkedInProfile, recruiterSearchQuery } from "./recruiter-followup";

describe("recruiter discovery", () => {
  it("keeps only HTTPS LinkedIn person profiles and normalizes tracking", () => {
    expect(linkedInProfile("https://de.linkedin.com/in/jane-doe?trk=search")).toBe("https://www.linkedin.com/in/jane-doe/");
    for (const url of ["https://linkedin.com.evil.org/in/jane", "https://www.linkedin.com/company/example", "http://linkedin.com/in/jane", "https://linkedin.com@evil.org/in/jane", "javascript:alert(1)", "https://linkedin.com:8000/in/jane"]) expect(linkedInProfile(url)).toBeNull();
  });
  it("grounds the public query in the supplied company and name", () => {
    expect(recruiterSearchQuery("Example", "Jane Doe")).toBe('site:linkedin.com/in/ "Example" "Jane Doe"');
    expect(recruiterSearchQuery("Example", "")).toContain('(recruiter OR "talent acquisition")');
    expect(recruiterSearchQuery('Example" OR site:evil.org', "Jane\nDoe")).not.toContain('" OR site:evil.org"');
  });
});
