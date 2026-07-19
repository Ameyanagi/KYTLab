import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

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
  const prisma = new PrismaClient();
  try {
    await prisma.kytSession.update({
      where: { id: session.id },
      data: { workflowVersion: 1 },
    });
  } finally {
    await prisma.$disconnect();
  }
  const me = await (await page.request.get("/api/me")).json();
  const health = await page.request.put(
    `/api/sessions/${session.id}/preparation/health/${me.user.id}`,
    { data: { fitForWork: true, ready: true } },
  );
  expect(health.ok()).toBeTruthy();
  return session;
}

test("presents an accessible English Field Guide landing page", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "See the work. Predict the risk. Act together." }),
  ).toBeVisible();
  await expect(page.getByAltText(/Realistic warehouse worksite/)).toBeVisible();
  await expect(page.getByText(/Collaborative Hazard Prediction Training \(KYT\)/)).toBeVisible();
  expect(await seriousAccessibilityViolations(page)).toEqual([]);
});

test("supports the authenticated four-round facilitator workspace", async ({ page }) => {
  const session = await createWorkedSession(page);
  await page.goto(`/sessions/${session.id}`);
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Set the team action goal" })).toBeVisible();
  await expect(page.getByText("IV", { exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: /Round 1: Identify the hazards/i }).click();
  const markerAction = page.getByRole("button", { name: "Place center marker" });
  await markerAction.focus();
  await markerAction.press("Enter");
  await expect(page.getByRole("dialog", { name: "Hazard at this marker" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /Round 2: Select the key hazards/i }).click();
  await expect(page.getByText("IV", { exact: true })).toBeVisible();
  await expect(page.locator(".risk-badge.critical")).toContainText("Critical");

  await page.getByRole("button", { name: /Round 4: Set the team action goal/i }).click();
  await page.getByRole("button", { name: "Start the team call" }).click();
  const teamCall = page.getByRole("dialog", { name: "Point, call, verify" });
  await expect(teamCall).toBeVisible();
  await page.getByRole("button", { name: "Call complete · Next" }).click();
  await expect(teamCall.getByText("Travel route clear — CHECK!", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Call complete · Next" }).click();
  await expect(
    page.getByText("Work safely, zero incidents — CHECK!", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Finish team call" }).click();

  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Report" }).click();
  const report = await popupPromise;
  await expect(report.getByRole("heading", { name: session.title, level: 1 })).toBeVisible();
  await expect(report.getByRole("heading", { name: /Develop countermeasures/ })).toBeVisible();
  await report.close();
  expect(await seriousAccessibilityViolations(page)).toEqual([]);
});

test("keeps core actions usable on a compact viewport", async ({ page }) => {
  const session = await createWorkedSession(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/sessions/${session.id}`);
  await expect(page.getByRole("button", { name: "Activities" })).toBeVisible();
  await page.getByRole("button", { name: "Open session menu" }).click();
  await expect(page.getByRole("button", { name: "Invite team" })).toBeVisible();
  await page.getByRole("button", { name: "Invite team" }).click();
  await expect(page.getByRole("dialog", { name: "Invite your team" })).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await seriousAccessibilityViolations(page)).toEqual([]);
});
