import AxeBuilder from "@axe-core/playwright";
import {
  type APIRequestContext,
  type BrowserContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { PrismaClient } from "@prisma/client";

const password = "safe-collaboration-password";
const uniqueEmail = (prefix: string) =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;

async function signUp(
  context: BrowserContext,
  name: string,
): Promise<{ id: string; name: string; email: string }> {
  const email = uniqueEmail(name.toLowerCase().replaceAll(" ", "-"));
  const signup = await context.request.post("/api/auth/sign-up/email", {
    data: { name, email, password },
  });
  expect(signup.ok(), await signup.text()).toBeTruthy();
  return (await (await context.request.get("/api/me")).json()).user;
}

async function workedSession(request: APIRequestContext) {
  const teamResponse = await request.post("/api/teams", {
    data: { name: `Realtime team ${Date.now()}` },
  });
  expect(teamResponse.ok(), await teamResponse.text()).toBeTruthy();
  const team = await teamResponse.json();
  const scenarios = await (await request.get("/api/scenarios")).json();
  const source = scenarios.find((item: { industry: string }) => item.industry === "Logistics");
  const example = await request.post(`/api/scenarios/${source.id}/example`, {
    data: { teamId: team.id },
  });
  expect(example.ok(), await example.text()).toBeTruthy();
  const session = (await example.json()) as { id: string; title: string; shareToken: string };
  const prisma = new PrismaClient();
  try {
    await prisma.kytSession.update({
      where: { id: session.id },
      data: { workflowVersion: 1 },
    });
  } finally {
    await prisma.$disconnect();
  }
  return session;
}

const seriousAccessibilityViolations = async (page: Page) => {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return results.violations.filter(
    (violation) => violation.impact === "serious" || violation.impact === "critical",
  );
};

test("supports signup, logout, and a fresh password login through the UI", async ({ page }) => {
  const email = uniqueEmail("browser-auth");
  await page.goto("/login?mode=signup");
  await page.getByLabel("Full name").fill("Browser Auth User");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Good to see you, Browser." })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("heading", {
      name: "See the work. Anticipate danger. Act together.",
    }),
  ).toBeVisible();
  expect((await page.request.get("/api/me")).status()).toBe(401);

  await page.getByRole("banner").getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("main").getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Good to see you, Browser." })).toBeVisible();
  expect(await seriousAccessibilityViolations(page)).toEqual([]);
});

test("does not strand a new account on a stale private demo scenario", async ({ page }) => {
  const email = uniqueEmail("stale-demo");
  await page.goto("/tasks/retired-public-demo");
  await page.getByRole("button", { name: "New to KYTLab? Create an account" }).click();
  await page.getByLabel("Full name").fill("Fresh Workspace User");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Good to see you, Fresh." })).toBeVisible();
  await expect(page).toHaveURL("/");
});

test("recovers signed-in stale links and provides the guided scenario tutorial", async ({
  page,
}) => {
  await signUp(page.context(), "Tutorial Facilitator");
  await page.goto("/tasks/retired-private-scenario");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("status")).toContainText("Scenario link unavailable");
  await expect(page.getByRole("status")).toContainText("returned to your dashboard");

  await page.getByRole("button", { name: "Prepare a scenario" }).click();
  await expect(page).toHaveURL("/tasks/new");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Show setup guide" }).click();
  const tutorial = page.getByRole("dialog", { name: "Name the work" });
  await expect(tutorial).toBeVisible();
  await expect(tutorial.getByLabel("Step 1 of 3")).toBeVisible();
  await expect(
    tutorial.getByText("Forklift operation in a warehouse", { exact: false }),
  ).toBeVisible();

  await tutorial.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByRole("dialog", { name: "Describe the situation" })).toBeVisible();
  await page.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByRole("dialog", { name: "Choose an image starting point" })).toBeVisible();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Work activity", { exact: true })).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Show setup guide" }).click();
  await expect(page.getByRole("dialog", { name: "Name the work" })).toBeVisible();
  expect(await seriousAccessibilityViolations(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("keeps two identities, presence, realtime writes, voting, and team calls independent", async ({
  browser,
}) => {
  const facilitatorContext = await browser.newContext();
  const memberContext = await browser.newContext();
  const facilitator = await signUp(facilitatorContext, "Realtime Facilitator");
  const member = await signUp(memberContext, "Realtime Member");
  const session = await workedSession(facilitatorContext.request);

  const facilitatorPage = await facilitatorContext.newPage();
  const memberPage = await memberContext.newPage();
  await facilitatorPage.goto(`/sessions/${session.id}`);
  await expect(facilitatorPage.getByText("Live", { exact: true })).toBeVisible();

  await memberPage.goto(`/sessions/${session.id}?t=${encodeURIComponent(session.shareToken)}`);
  await expect(memberPage).toHaveURL(`/sessions/${session.id}`);
  await expect(memberPage.getByText("Live", { exact: true })).toBeVisible();

  const memberHazardText =
    "The crossing is hidden by stored materials, and the pedestrian steps into the forklift route without checking, resulting in a collision.";
  const created = await memberContext.request.post(`/api/sessions/${session.id}/hazards`, {
    data: {
      body: memberHazardText,
      unsafeState: "The crossing is hidden by stored materials.",
      unsafeAction: "The pedestrian steps into the forklift route without checking.",
      accidentType: "collision",
    },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const memberHazard = await created.json();
  expect(memberHazard.authorId).toBe(member.id);

  const realtimeNote = "The temporary storage rack narrows the crossing during this shift.";
  const note = await memberContext.request.post(`/api/sessions/${session.id}/notes`, {
    data: { body: realtimeNote },
  });
  expect(note.ok(), await note.text()).toBeTruthy();
  await expect(facilitatorPage.getByText(realtimeNote)).toBeVisible();
  await expect(memberPage.getByText(realtimeNote)).toBeVisible();

  // The mutation gives both clients a deterministic rehydrate point after the
  // second socket joined, so this is a real Redis/WebSocket presence count.
  await expect(facilitatorPage.getByText("2 online")).toBeVisible();
  await expect(memberPage.getByText("2 online")).toBeVisible();

  const vote = await memberContext.request.post(
    `/api/sessions/${session.id}/hazards/${memberHazard.id}/vote`,
  );
  expect(vote.ok(), await vote.text()).toBeTruthy();
  const afterVote = await (
    await facilitatorContext.request.get(`/api/sessions/${session.id}`)
  ).json();
  const storedHazard = afterVote.hazards.find(
    (hazard: { id: string }) => hazard.id === memberHazard.id,
  );
  expect(storedHazard.authorId).toBe(member.id);
  expect(storedHazard.voterIds).toEqual([member.id]);
  expect(facilitator.id).not.toBe(member.id);

  await expect(memberPage.getByRole("heading", { name: "Set the team action goal" })).toBeVisible();
  await expect(memberPage.getByRole("button", { name: "Start the team call" })).toHaveCount(0);

  await facilitatorPage.getByRole("button", { name: "Start the team call" }).click();
  await expect(facilitatorPage.getByRole("dialog", { name: "Point, call, verify" })).toBeVisible();
  await expect(memberPage.getByRole("dialog", { name: "Point, call, verify" })).toBeVisible();

  const signout = await memberContext.request.post("/api/auth/sign-out", {
    headers: { Origin: "http://127.0.0.1:3000" },
  });
  expect(signout.ok(), await signout.text()).toBeTruthy();
  expect(
    (
      await memberContext.request.post(`/api/sessions/${session.id}/notes`, {
        data: { body: "This request is made after logout." },
      })
    ).status(),
  ).toBe(401);
  await memberPage.reload();
  await expect(memberPage.getByRole("heading", { name: "Sign in to KYTLab" })).toBeVisible();

  await Promise.all([facilitatorContext.close(), memberContext.close()]);
});

test("renders the durable report accessibly at desktop and compact widths", async ({ browser }) => {
  const context = await browser.newContext();
  await signUp(context, "Report Facilitator");
  const session = await workedSession(context.request);
  const page = await context.newPage();
  await page.goto(`/report/${session.id}`);
  await expect(page.getByRole("heading", { name: session.title, level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Participants" })).toBeVisible();
  await expect(page.getByText("Report Facilitator — facilitator")).toBeVisible();
  await expect(page.getByText(/Added by Report Facilitator/).first()).toBeVisible();
  await expect(page.getByText(/0 votes/).first()).toBeVisible();
  await expect(page.getByText("Adopted", { exact: false }).first()).toBeVisible();
  await expect(page.getByText(/does not replace a task-specific risk assessment/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Print / save PDF" })).toBeVisible();
  expect(await seriousAccessibilityViolations(page)).toEqual([]);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("heading", { name: session.title, level: 1 })).toBeVisible();
  expect(await seriousAccessibilityViolations(page)).toEqual([]);
  await context.close();
});
