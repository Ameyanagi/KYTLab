import AxeBuilder from "@axe-core/playwright";
import {
  type APIRequestContext,
  type APIResponse,
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  test,
} from "@playwright/test";

const password = "safe-novice-workflow-password";

type User = { id: string; name: string; email: string };
type Account = {
  context: BrowserContext;
  request: APIRequestContext;
  user: User;
  email: string;
};
type Dashboard = {
  teams: Array<{ id: string; name: string; role: "owner" | "member"; memberCount: number }>;
};
type Scenario = { id: string; industry: string; imageUrl: string | null };
type Session = {
  id: string;
  mode: "standard" | "daily";
  workflowVersion: 1 | 2;
  round: number;
};

const uniqueEmail = (name: string) =>
  `${name.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;

async function expectOk(response: APIResponse) {
  if (!response.ok()) throw new Error(`${response.status()} ${await response.text()}`);
  return response;
}

async function signUp(browser: Browser, name: string): Promise<Account> {
  const context = await browser.newContext();
  const request = context.request;
  const email = uniqueEmail(name);
  await expectOk(
    await request.post("/api/auth/sign-up/email", {
      data: { name, email, password },
    }),
  );
  const me = await expectOk(await request.get("/api/me"));
  return {
    context,
    request,
    email,
    user: ((await me.json()) as { user: User }).user,
  };
}

async function dashboard(request: APIRequestContext) {
  const response = await expectOk(await request.get("/api/dashboard"));
  return (await response.json()) as Dashboard;
}

async function expectAccessible(page: Page) {
  await page.evaluate(async () => {
    const animations = Array.from(document.querySelectorAll("button:not(:disabled)")).flatMap(
      (button) => button.getAnimations(),
    );
    await Promise.all(animations.map((animation) => animation.finished.catch(() => undefined)));
  });
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(
    results.violations.filter(
      (violation) => violation.impact === "serious" || violation.impact === "critical",
    ),
  ).toEqual([]);
}

async function prepareSession(page: Page) {
  await expect(page.getByRole("heading", { name: "Confirm the work" })).toBeVisible();
  await page.getByRole("button", { name: "Confirm illustration" }).click();
  await page.getByRole("button", { name: "Confirm ready" }).click();
  await expect(page.getByRole("button", { name: "Start: Understand the situation" })).toBeEnabled();
  await page.getByRole("button", { name: "Start: Understand the situation" }).click();
}

test("signup provisions one named starter team and sign-in remains idempotent", async ({
  browser,
}) => {
  const account = await signUp(browser, "Avery Stone");
  try {
    const first = await dashboard(account.request);
    const firstOwned = first.teams.filter((team) => team.role === "owner");
    expect(first.teams).toHaveLength(1);
    expect(firstOwned).toHaveLength(1);
    expect(firstOwned[0].name).toBe("Avery Stone’s Team");

    await expectOk(
      await account.request.post("/api/auth/sign-out", {
        headers: { Origin: "http://127.0.0.1:3000" },
      }),
    );
    expect((await account.request.get("/api/me")).status()).toBe(401);
    await expectOk(
      await account.request.post("/api/auth/sign-in/email", {
        data: { email: account.email, password },
      }),
    );

    const second = await dashboard(account.request);
    const secondOwned = second.teams.filter((team) => team.role === "owner");
    expect(second.teams).toHaveLength(1);
    expect(secondOwned).toHaveLength(1);
    expect(secondOwned[0]).toMatchObject({ id: firstOwned[0].id, name: "Avery Stone’s Team" });
  } finally {
    await account.context.close();
  }
});

test("new sessions use only the Basic Four-Round creation path", async ({ browser }) => {
  const facilitator = await signUp(browser, "Basic Four-Round Facilitator");
  try {
    const currentDashboard = await dashboard(facilitator.request);
    const team = currentDashboard.teams.find((item) => item.role === "owner");
    expect(team).toBeTruthy();

    const scenariosResponse = await expectOk(await facilitator.request.get("/api/scenarios"));
    const scenarios = (await scenariosResponse.json()) as Scenario[];
    const source = scenarios.find((item) => item.industry === "Logistics" && item.imageUrl);
    expect(source).toBeTruthy();
    const taskResponse = await expectOk(
      await facilitator.request.post(`/api/scenarios/${source?.id}/use`),
    );
    const task = (await taskResponse.json()) as { id: string };

    const rejectedDaily = await facilitator.request.post("/api/sessions", {
      data: { taskId: task.id, teamId: team?.id, mode: "daily" },
    });
    expect(rejectedDaily.status()).toBe(400);

    const page = await facilitator.context.newPage();
    await page.goto(`/tasks/${task.id}`);
    await expect(page.getByText("BASIC FOUR-ROUND KYT", { exact: true })).toBeVisible();
    await expect(page.getByText("Daily one-danger practice", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: /Create session|Start session/ }).click();
    await expect(page).toHaveURL(/\/sessions\/[a-z0-9]+$/);

    const sessionId = page.url().split("/").at(-1);
    expect(sessionId).toBeTruthy();
    const sessionResponse = await expectOk(
      await facilitator.request.get(`/api/sessions/${sessionId}`),
    );
    const session = (await sessionResponse.json()) as Session;
    expect(session).toMatchObject({ mode: "standard", workflowVersion: 2, round: 0 });

    await expect(page.getByText("Basic Four-Round KYT", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Confirm the work$/ })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Round 1: Understand the situation" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Round 2: Identify the priority hazard" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Round 3: Develop control actions" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Round 4: Set the team action goal" }),
    ).toBeVisible();
    await expectAccessible(page);

    await prepareSession(page);
    await expect(page.getByRole("heading", { name: "Understand the situation" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add a hazard" })).toBeVisible();
    await expect(page.getByText("Votes remaining", { exact: true })).toHaveCount(0);

    const worksite = page.locator(".worksite");
    await worksite.click({ position: { x: 260, y: 180 } });
    const markerDialog = page.getByRole("dialog", { name: "Link marker to danger" });
    await expect(markerDialog).toBeVisible();
    await markerDialog
      .getByLabel("Danger sentence")
      .fill("The suspended component could swing and strike the nearby worker.");
    await markerDialog.getByRole("button", { name: "Save marker and danger" }).click();
    await expect(
      page.getByText("The suspended component could swing and strike the nearby worker.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /Hazard marker 1/ })).toBeVisible();

    const markerBox = await page.getByRole("button", { name: /Hazard marker 1/ }).boundingBox();
    expect(markerBox).toBeTruthy();
    await page.getByRole("button", { name: "Add a hazard" }).click();
    await expect(page.getByRole("dialog", { name: "Add a danger" })).toBeVisible();
    const modalOwnsMarkerPoint = await page.evaluate(
      ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest(".modal-backdrop")),
      { x: markerBox!.x + markerBox!.width / 2, y: markerBox!.y + markerBox!.height / 2 },
    );
    expect(modalOwnsMarkerPoint).toBe(true);
    const unmarkedDanger = page.getByRole("dialog", { name: "Add a danger" });
    await unmarkedDanger
      .getByLabel("Danger sentence")
      .fill("The hose across the aisle could cause a worker to trip and fall.");
    await unmarkedDanger.getByRole("button", { name: "Save danger" }).click();
    await expect(page.locator(".hazard-card.structured")).toHaveCount(2);

    await worksite.click({ position: { x: 520, y: 260 } });
    const linkExistingDialog = page.getByRole("dialog", { name: "Link marker to danger" });
    await expect(linkExistingDialog.getByLabel("Link this marker to")).toHaveValue(/.+/);
    await expect(linkExistingDialog.getByLabel("Danger sentence")).toHaveValue(
      "The hose across the aisle could cause a worker to trip and fall.",
    );
    await linkExistingDialog.getByRole("button", { name: "Save marker and danger" }).click();
    await expect(page.locator(".hazard-card.structured")).toHaveCount(2);
    await expect(page.getByRole("button", { name: /Hazard marker 2/ })).toBeVisible();

    const linkedDangerCard = page
      .locator(".hazard-card.structured")
      .filter({ hasText: "The hose across the aisle could cause a worker to trip and fall." });
    await linkedDangerCard.getByRole("button", { name: "Delete" }).click();
    await expect(page.locator(".hazard-card.structured")).toHaveCount(1);
    await expect(page.getByRole("button", { name: /Hazard marker 2/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Hazard marker 1/ })).toBeVisible();
  } finally {
    await facilitator.context.close();
  }
});
