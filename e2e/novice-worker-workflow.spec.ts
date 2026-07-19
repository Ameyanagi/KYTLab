import AxeBuilder from "@axe-core/playwright";
import {
  type APIRequestContext,
  type APIResponse,
  type Browser,
  type BrowserContext,
  expect,
  type Locator,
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
  title: string;
  shareToken: string;
  mode: "standard" | "daily";
  workflowVersion: 1 | 2;
  annotations: Array<{ id: string; xRatio: number; yRatio: number }>;
  hazards: Array<{
    id: string;
    body: string;
    annotationId: string | null;
    isKey: boolean;
    severity: number | null;
    likelihood: number | null;
    voterIds: string[];
  }>;
  measures: Array<{ id: string; adopted: boolean }>;
  goals: Array<{ id: string; callout: string }>;
  teamCallCompletedAt: string | null;
};

type CreatedSession = {
  session: Session;
  team: Dashboard["teams"][number];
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

async function createV2Session(
  account: Account,
  mode: "standard" | "daily",
): Promise<CreatedSession> {
  const currentDashboard = await dashboard(account.request);
  const team = currentDashboard.teams.find((item) => item.role === "owner");
  expect(team).toBeTruthy();

  const scenariosResponse = await expectOk(await account.request.get("/api/scenarios"));
  const scenarios = (await scenariosResponse.json()) as Scenario[];
  const source = scenarios.find((item) => item.industry === "Logistics" && item.imageUrl);
  expect(source).toBeTruthy();

  const taskResponse = await expectOk(
    await account.request.post(`/api/scenarios/${source?.id}/use`),
  );
  const task = (await taskResponse.json()) as { id: string };
  const sessionResponse = await expectOk(
    await account.request.post("/api/sessions", {
      data: { taskId: task.id, teamId: team?.id, mode },
    }),
  );
  return {
    session: (await sessionResponse.json()) as Session,
    team: team as Dashboard["teams"][number],
  };
}

async function sessionState(request: APIRequestContext, sessionId: string) {
  const response = await expectOk(await request.get(`/api/sessions/${sessionId}`));
  return (await response.json()) as Session;
}

async function seriousAccessibilityViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return results.violations.filter(
    (violation) => violation.impact === "serious" || violation.impact === "critical",
  );
}

async function expectAccessible(page: Page) {
  await page.evaluate(async () => {
    const animations = Array.from(document.querySelectorAll("button:not(:disabled)")).flatMap(
      (button) => button.getAnimations(),
    );
    await Promise.all(animations.map((animation) => animation.finished.catch(() => undefined)));
  });
  expect(await seriousAccessibilityViolations(page)).toEqual([]);
}

async function expectMinimumTarget(locator: Locator, minimum = 44) {
  const box = await locator.boundingBox();
  expect(box, "Expected the interactive target to have a bounding box").not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(minimum);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(minimum);
}

async function prepareSession(page: Page, expectedParticipants: number) {
  await expect(page.getByRole("heading", { name: "Confirm the work" })).toBeVisible();
  await page.getByRole("button", { name: "Confirm illustration" }).click();
  await expect(page.getByRole("button", { name: "Illustration confirmed" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm ready" })).toHaveCount(
    expectedParticipants,
  );
  for (let remaining = expectedParticipants; remaining > 0; remaining -= 1) {
    await page.getByRole("button", { name: "Confirm ready" }).first().click();
    await expect(page.getByRole("button", { name: "Confirm ready" })).toHaveCount(remaining - 1);
  }
  await expect(page.getByRole("button", { name: /Start:/ })).toBeEnabled();
  await page.getByRole("button", { name: /Start:/ }).click();
}

async function buildDanger(page: Page, sentence: string, path: "marker" | "markerless") {
  if (path === "marker") {
    const markerAction = page.getByRole("button", { name: "Place center marker" });
    await markerAction.focus();
    await markerAction.press("Enter");
  } else {
    await page.getByRole("button", { name: /^Add a danger(?: without a marker)?$/ }).click();
  }

  const builder = page.getByRole("dialog", { name: /Add a danger|Edit danger/ });
  await expect(builder).toBeVisible();
  if (path === "marker") {
    await expect(builder.getByText(/Selected marker: 50% from the left/)).toBeVisible();
    await expect(builder.locator(".builder-evidence-marker")).toBeVisible();
  }
  await expect(builder.getByLabel("What causes the danger?")).toHaveCount(0);
  await expect(builder.getByLabel("What could happen?")).toHaveCount(0);
  await expect(builder.getByRole("button", { name: /Next:/ })).toHaveCount(0);
  await builder.getByLabel("Danger sentence").fill(sentence);
  await builder.getByRole("button", { name: "Save danger" }).click();
  await expect(builder).toHaveCount(0);
}

async function buildAction(page: Page, sentence: string) {
  await page.getByRole("button", { name: /^Add (?:a practical )?action$/ }).click();
  const builder = page.getByRole("dialog", {
    name: /Add a practical action|Edit practical action/,
  });
  await expect(builder).toBeVisible();
  await expect(builder.getByLabel("Who will act?")).toHaveCount(0);
  await expect(builder.getByLabel("What will they do?")).toHaveCount(0);
  await expect(builder.getByLabel("When will it happen?")).toHaveCount(0);
  await expect(builder.getByLabel("How will the team confirm it?")).toHaveCount(0);
  await expect(builder.getByRole("button", { name: "Next", exact: true })).toHaveCount(0);
  await builder.getByLabel("Practical action").fill(sentence);
  await builder.getByRole("button", { name: /save.*action/i }).click();
  await expect(builder).toHaveCount(0);
}

async function completeTeamCall(page: Page, callout: string) {
  await page.getByRole("button", { name: "Start the team call" }).click();
  const teamCall = page.getByRole("dialog", { name: "Point, call, verify" });
  await expect(teamCall).toBeVisible();
  await expect(teamCall.getByText("Team commitment", { exact: true })).toBeVisible();

  await teamCall.getByRole("button", { name: "Call complete · Next" }).click();
  await expect(teamCall.getByText("Repeat 1 of 3", { exact: true })).toBeVisible();
  await expect(teamCall.getByText(callout, { exact: true })).toBeVisible();
  await teamCall.getByRole("button", { name: "Call complete · Next" }).click();
  await expect(teamCall.getByText("Repeat 2 of 3", { exact: true })).toBeVisible();
  await teamCall.getByRole("button", { name: "Call complete · Next" }).click();
  await expect(teamCall.getByText("Repeat 3 of 3", { exact: true })).toBeVisible();
  await teamCall.getByRole("button", { name: "Call complete · Next" }).click();
  await expect(teamCall.getByText("Understanding check", { exact: true })).toBeVisible();
  await teamCall.getByRole("button", { name: "Confirm team call complete" }).click();
  await expect(teamCall).toHaveCount(0);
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

test("Standard v2 guides facilitator and worker from evidence through a read-only report", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const facilitator = await signUp(browser, "Standard Facilitator");
  const worker = await signUp(browser, "Standard Worker");
  try {
    const { session } = await createV2Session(facilitator, "standard");
    expect(session.workflowVersion).toBe(2);
    expect(session.mode).toBe("standard");

    const join = await expectOk(
      await worker.request.post(`/api/sessions/${session.id}/join`, {
        data: { token: session.shareToken },
      }),
    );
    expect(((await join.json()) as Session).workflowVersion).toBe(2);

    const facilitatorPage = await facilitator.context.newPage();
    const workerPage = await worker.context.newPage();
    await facilitatorPage.goto(`/sessions/${session.id}`);
    await expectAccessible(facilitatorPage);
    await prepareSession(facilitatorPage, 2);
    await expect(
      facilitatorPage.getByRole("heading", { name: /Find (?:the )?dangers/ }),
    ).toBeVisible();
    await expectAccessible(facilitatorPage);

    await buildDanger(
      facilitatorPage,
      "Because the pallet blocks the shared aisle, a pedestrian could step into the forklift path.",
      "marker",
    );
    const marker = facilitatorPage.getByRole("button", { name: /Hazard marker 1:/ });
    await expect(marker).toBeVisible();
    await expectMinimumTarget(marker);
    const beforeMove = await sessionState(facilitator.request, session.id);
    await marker.focus();
    await marker.press("ArrowRight");
    await expect
      .poll(
        async () => (await sessionState(facilitator.request, session.id)).annotations[0]?.xRatio,
      )
      .toBeGreaterThan(beforeMove.annotations[0]?.xRatio ?? 0);

    await buildDanger(
      facilitatorPage,
      "Because the driver cannot see around the stacked load, the forklift could strike a person at the crossing.",
      "markerless",
    );

    await workerPage.goto(`/sessions/${session.id}`);
    await expect(workerPage.getByRole("heading", { name: /Find (?:the )?dangers/ })).toBeVisible();
    await buildDanger(
      workerPage,
      "Because loose wrapping lies across the walking route, a worker could trip and fall beside moving equipment.",
      "markerless",
    );
    expect(
      (
        await worker.request.patch(`/api/sessions/${session.id}/round`, {
          data: { round: 2 },
        })
      ).status(),
    ).toBe(403);

    await facilitatorPage.reload();
    const dangerCards = facilitatorPage.locator(".hazard-card.structured");
    await expect(dangerCards).toHaveCount(3);
    for (const dangerCard of await dangerCards.all()) {
      await expect(
        dangerCard.getByRole("button", { name: "Edit danger", exact: true }),
      ).toBeVisible();
      await dangerCard.getByText("AI advice", { exact: true }).click();
      await expect(
        dangerCard.getByRole("button", { name: "Ask AI for advice", exact: true }),
      ).toBeVisible();
    }
    await expect(facilitatorPage.getByRole("button", { name: "Improve with AI" })).toHaveCount(0);
    await expect(facilitatorPage.getByRole("heading", { name: "Next decision" })).toBeVisible();
    await expect(facilitatorPage.getByText("Choose one or two focus dangers.")).toBeVisible();

    await facilitatorPage
      .getByRole("button", { name: /Continue: Choose (?:the )?focus(?: danger)?/ })
      .click();
    await expect(
      facilitatorPage.getByRole("heading", { name: /Choose (?:the )?focus(?: danger)?/ }),
    ).toBeVisible();
    await workerPage.reload();
    const workerFirstDanger = workerPage.locator(".hazard-card.structured").first();
    await workerFirstDanger.getByRole("button", { name: /^Vote/ }).click();
    await expect(workerFirstDanger.getByRole("button", { name: /Voted/ })).toBeVisible();
    await expect(
      workerFirstDanger.getByRole("button", { name: /Choose focus|Make this the focus/ }),
    ).toBeDisabled();

    await facilitatorPage.reload();
    await facilitatorPage
      .locator(".hazard-card.structured")
      .first()
      .getByRole("button", { name: /Choose focus|Make this the focus/ })
      .click();
    await facilitatorPage.getByRole("button", { name: /3 Severe/ }).click();
    await facilitatorPage.getByRole("button", { name: /3 Likely/ }).click();
    await expect(facilitatorPage.locator(".risk-badge.critical")).toContainText("Critical");
    const focused = await sessionState(facilitator.request, session.id);
    expect(focused.hazards.filter((hazard) => hazard.isKey)).toHaveLength(1);
    expect(focused.hazards.find((hazard) => hazard.isKey)).toMatchObject({
      severity: 3,
      likelihood: 3,
    });
    const continueToActions = facilitatorPage.getByRole("button", {
      name: "Continue: Plan practical actions",
    });
    await expect(continueToActions).toBeEnabled();
    await expect(continueToActions).toHaveCSS("opacity", "1");
    await expectAccessible(facilitatorPage);

    await continueToActions.click();
    await workerPage.reload();
    await buildAction(
      workerPage,
      "Before the forklift enters the crossing, the spotter will stop it and guide it through the shared aisle, and the driver and spotter will confirm the route is clear.",
    );
    await facilitatorPage.reload();
    await buildAction(
      facilitatorPage,
      "Before travel begins, the forklift operator will remove the stacked load from the forward sightline and confirm the full shared aisle is visible.",
    );
    for (const actionCard of await facilitatorPage.locator(".measure-card").all()) {
      await expect(
        actionCard.getByRole("button", { name: "Edit practical action", exact: true }),
      ).toBeVisible();
      await expect(
        actionCard.getByRole("button", { name: "Ask AI about practical action", exact: true }),
      ).toBeVisible();
    }
    await facilitatorPage.getByRole("button", { name: "Make priority" }).first().click();
    const planned = await sessionState(facilitator.request, session.id);
    expect(planned.measures).toHaveLength(2);
    expect(planned.measures.filter((measure) => measure.adopted)).toHaveLength(1);

    await facilitatorPage
      .getByRole("button", { name: /Continue: (?:Make the )?Team commitment/i })
      .click();
    await facilitatorPage.getByLabel("Point-and-say phrase").fill("Travel route clear");
    await facilitatorPage.getByRole("button", { name: "Save team commitment" }).click();
    const callout = "Travel route clear — CHECK!";
    await expect(facilitatorPage.getByText(callout, { exact: true })).toBeVisible();
    await workerPage.reload();
    await expect(workerPage.getByRole("button", { name: "Start the team call" })).toHaveCount(0);
    await completeTeamCall(facilitatorPage, callout);
    await expect(facilitatorPage.getByText("Team call complete")).toBeVisible();
    await expectAccessible(facilitatorPage);

    await facilitatorPage.getByRole("button", { name: "Complete session" }).click();
    await expect(
      facilitatorPage.locator(".read-only-banner").getByText("Session complete", { exact: true }),
    ).toBeVisible();
    await expect(facilitatorPage.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
    expect(
      (
        await worker.request.post(`/api/sessions/${session.id}/hazards`, {
          data: {
            body: "Because a completed record is edited, the read-only audit trail could change.",
          },
        })
      ).status(),
    ).toBe(409);
    await workerPage.reload();
    await expect(
      workerPage.locator(".read-only-banner").getByText("Session complete", { exact: true }),
    ).toBeVisible();
    await expect(workerPage.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);

    await facilitatorPage.goto(`/report/${session.id}`);
    await expect(
      facilitatorPage.getByRole("heading", { name: session.title, level: 1 }),
    ).toBeVisible();
    await expect(
      facilitatorPage.getByRole("heading", { name: /Find (?:the )?dangers/ }),
    ).toBeVisible();
    await expect(facilitatorPage.getByText(callout, { exact: true })).toBeVisible();
    await expect(facilitatorPage.getByText(/Three-repeat team call confirmed on/)).toBeVisible();
    await expectAccessible(facilitatorPage);
  } finally {
    await Promise.all([facilitator.context.close(), worker.context.close()]);
  }
});

test("Daily v2 stays one-danger and mobile-friendly through completion and report", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const facilitator = await signUp(browser, "Daily Facilitator");
  try {
    const { session } = await createV2Session(facilitator, "daily");
    const page = await facilitator.context.newPage();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/sessions/${session.id}`);
    await expectAccessible(page);
    await prepareSession(page, 1);
    await expect(page.getByRole("heading", { name: "Choose today's danger" })).toBeVisible();

    const evidence = page.locator(".evidence-strip");
    await expect(evidence).toBeVisible();
    await expect(evidence).toHaveCSS("position", "sticky");
    await expectMinimumTarget(evidence.getByRole("button", { name: "View full image" }));
    const addDanger = page.getByRole("button", { name: /^Add a danger(?: without a marker)?$/ });
    await expectMinimumTarget(addDanger);
    await buildDanger(
      page,
      "Because a wet patch crosses the only walking route, a worker could slip into the moving cart lane.",
      "markerless",
    );
    await expect(page.getByRole("button", { name: "Edit danger", exact: true })).toBeVisible();
    await page.getByText("AI advice", { exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Ask AI for advice", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Votes remaining")).toHaveCount(0);
    await expect(page.getByText("Rate the focus danger")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Choose one focus danger/ })).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /^Add a danger(?: without a marker)?$/ }),
    ).toHaveCount(0);
    await expectAccessible(page);

    await page.getByRole("button", { name: "Continue: Plan one practical action" }).click();
    await buildAction(
      page,
      "Before anyone enters the work area, the area owner will dry the walking route, place the cart behind the barrier, and point to the dry route and closed barrier.",
    );
    await expect(
      page.getByRole("button", { name: "Edit practical action", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Ask AI about practical action", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Adopted", { exact: true })).toBeVisible();
    const actionState = await sessionState(facilitator.request, session.id);
    expect(actionState.measures).toHaveLength(1);
    expect(actionState.measures[0].adopted).toBe(true);

    await page.getByRole("button", { name: /Continue: (?:Make the )?Team commitment/i }).click();
    await page.getByLabel("Point-and-say phrase").fill("Walking route dry");
    await page.getByRole("button", { name: "Save team commitment" }).click();
    const callout = "Walking route dry — CHECK!";
    await completeTeamCall(page, callout);
    await page.getByRole("button", { name: "Complete session" }).click();
    await expect(
      page.locator(".read-only-banner").getByText("Session complete", { exact: true }),
    ).toBeVisible();

    await page.goto(`/report/${session.id}`);
    await expect(page.getByRole("heading", { name: session.title, level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Choose today's danger" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Risk matrix used" })).toHaveCount(0);
    await expect(page.getByText(callout, { exact: true })).toBeVisible();
    await expect(page.getByText(/Three-repeat team call confirmed on/)).toBeVisible();
    await expectMinimumTarget(page.getByRole("button", { name: "Print / save PDF" }));
    await expectAccessible(page);
  } finally {
    await facilitator.context.close();
  }
});
