import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const seriousAccessibilityViolations = async (page: Page) => {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return results.violations.filter(
    (violation) => violation.impact === "serious" || violation.impact === "critical",
  );
};

async function createWorkedSession(page: Page) {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  const signup = await page.request.post("/api/auth/sign-up/email", {
    data: { name: "Field Guide Facilitator", email, password: "safe-e2e-password" },
  });
  expect(signup.ok()).toBeTruthy();
  const teamResponse = await page.request.post("/api/teams", {
    data: { name: "Field Guide Safety Team" },
  });
  expect(teamResponse.ok()).toBeTruthy();
  const team = await teamResponse.json();
  const scenariosResponse = await page.request.get("/api/scenarios");
  expect(scenariosResponse.ok()).toBeTruthy();
  const scenarios = await scenariosResponse.json();
  const exampleResponse = await page.request.post(
    `/api/scenarios/${scenarios.find((item: { industry: string }) => item.industry === "Logistics").id}/example`,
    { data: { teamId: team.id } },
  );
  expect(exampleResponse.ok()).toBeTruthy();
  const session = (await exampleResponse.json()) as {
    id: string;
    title: string;
    measures: Array<{ adopted: boolean }>;
  };
  expect(session.measures.filter((measure) => measure.adopted)).toHaveLength(1);
  return { ...session, teamId: team.id };
}

test("presents an accessible English Field Guide landing page", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "See the work. Anticipate danger. Act together." }),
  ).toBeVisible();
  await expect(page.getByAltText(/Realistic warehouse worksite/)).toBeVisible();
  await expect(page.getByText(/Kiken Yochi Training/)).toBeVisible();
  expect(await seriousAccessibilityViolations(page)).toEqual([]);
});

test("supports the authenticated four-round facilitator workspace", async ({ page }) => {
  const session = await createWorkedSession(page);
  await page.goto(`/sessions/${session.id}`);
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Set the team action goal" })).toBeVisible();
  await expect(page.getByText("IV", { exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: /Review: Understand the situation/i }).click();
  await expect(page.getByText("Reviewing saved work", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Return to live step", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Return to live step", exact: true }).click();
  await page.getByRole("button", { name: "Start the team call" }).click();
  const teamCall = page.getByRole("dialog", { name: "Point, call, verify" });
  await expect(teamCall).toBeVisible();
  await page.getByRole("button", { name: "Commitment read · Start pointing" }).click();
  await expect(teamCall.getByText("Travel route clear — CHECK!", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "First call done · Repeat" }).click();
  await expect(teamCall.getByText("Travel route clear — CHECK!", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Second call done · Final repeat" }).click();
  await expect(teamCall.getByText("Travel route clear — CHECK!", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Third call done · Check understanding" }).click();
  await expect(
    teamCall.getByText("Does everyone understand what we will do, check, and say?", {
      exact: true,
    }),
  ).toBeVisible();
  await teamCall.getByRole("checkbox", { name: /Field Guide Facilitator/ }).check();
  await page.getByRole("button", { name: "Confirm team call complete" }).click();
  await expect(teamCall).toBeHidden();

  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Report" }).click();
  const report = await popupPromise;
  await expect(report.getByRole("heading", { name: session.title, level: 1 })).toBeVisible();
  await expect(report.getByRole("heading", { name: /Develop control actions/ })).toBeVisible();
  await report.close();
  expect(await seriousAccessibilityViolations(page)).toEqual([]);
});

test("keeps core actions usable on a compact viewport", async ({ page }) => {
  const session = await createWorkedSession(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/sessions/${session.id}`);
  const activitiesTab = page.getByRole("tab", { name: "Activities" });
  const illustrationTab = page.getByRole("tab", { name: "Illustration" });
  await expect(activitiesTab).toBeVisible();
  await activitiesTab.focus();
  await activitiesTab.press("ArrowLeft");
  await expect(illustrationTab).toBeFocused();
  await expect(illustrationTab).toHaveAttribute("aria-selected", "true");
  await illustrationTab.press("End");
  await expect(activitiesTab).toBeFocused();
  await page.getByRole("button", { name: "Open session menu" }).click();
  await expect(page.getByRole("button", { name: "Invite team" })).toBeVisible();
  await page.getByRole("button", { name: "Invite team" }).click();
  await expect(page.getByRole("dialog", { name: "Invite your team" })).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await seriousAccessibilityViolations(page)).toEqual([]);
});

test("lets a signed-in member check the team roster without exposing email", async ({ page }) => {
  await createWorkedSession(page);
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "View members of Field Guide Safety Team" }).click();
  const roster = page.getByRole("dialog", { name: "Field Guide Safety Team" });
  await expect(roster).toBeVisible();
  await expect(roster.getByText("Field Guide Facilitator", { exact: true })).toBeVisible();
  await expect(roster.getByText("You", { exact: true })).toBeVisible();
  await expect(roster.getByText("Owner", { exact: true })).toBeVisible();
  await expect(roster).not.toContainText("@example.com");
  expect(await seriousAccessibilityViolations(page)).toEqual([]);
});
