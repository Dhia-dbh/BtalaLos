import { expect, test } from "@playwright/test";
import { resetData, sql } from "./support";

test.beforeAll(async () => {
  await resetData();
  await sql(`INSERT INTO "Application" (id, title, company, role, "applicationType", "documentMode", "updatedAt") VALUES ('followup-job', 'Engineer at Example', 'Example', 'Engineer', 'JOB', 'LATEX', now()), ('followup-phd', 'Researcher at University', 'University', 'Researcher', 'PHD', 'LATEX', now())`);
  await sql(`INSERT INTO "RecruiterFollowup" (id, "applicationId", candidates, "selectedUrl", message, query, evidence, "updatedAt") VALUES ('followup-draft', 'followup-job', $1::jsonb, 'https://www.linkedin.com/in/example-recruiter/', 'Hello, I am following up regarding the Engineer position.', 'site:linkedin.com/in/ Example recruiter', '{}'::jsonb, now())`, [JSON.stringify([{ title: "Example recruiter", url: "https://www.linkedin.com/in/example-recruiter/", description: "Indexed recruiter profile, verify current company." }])]);
});

test("edits and preserves a job LinkedIn draft without sending it", async ({ page }, testInfo) => {
  await page.goto("/applications/followup-job?tab=overview");
  await expect(page.getByRole("heading", { name: "LinkedIn recruiter follow-up" })).toBeVisible();
  await expect(page.getByLabel("Possible recruiter profile")).toHaveValue("https://www.linkedin.com/in/example-recruiter/");
  const message = "Hello, I would appreciate an update on the Engineer position. Thank you for your time.";
  await page.getByLabel("LinkedIn follow-up message").fill(message);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("LinkedIn follow-up message")).toHaveValue(message);
  await expect(page.getByLabel("Possible recruiter profile")).toHaveValue("https://www.linkedin.com/in/example-recruiter/");
  await expect(page.getByRole("link", { name: "Open selected profile" })).toHaveAttribute("href", "https://www.linkedin.com/in/example-recruiter/");
  await expect(page.getByRole("button", { name: /send.*LinkedIn/i })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("recruiter-followup.png"), fullPage: true });
});

test("keeps recruiter follow-up out of PhD applications", async ({ page }) => {
  await page.goto("/applications/followup-phd?tab=overview");
  await expect(page.getByText("PhD — CV and letter tailored", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "LinkedIn recruiter follow-up" })).toHaveCount(0);
});
