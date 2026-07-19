import { type APIRequestContext, type BrowserContext, expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

async function signUp(request: APIRequestContext, name: string) {
  const email = `${name.toLowerCase().replaceAll(" ", "-")}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  const response = await request.post("/api/auth/sign-up/email", {
    data: { name, email, password: "safe-security-password" },
  });
  expect(response.ok()).toBeTruthy();
  return email;
}

async function workedSession(request: APIRequestContext, teamName = "Integrity Team") {
  const teamResponse = await request.post("/api/teams", { data: { name: teamName } });
  const team = await teamResponse.json();
  const scenarios = await (await request.get("/api/scenarios")).json();
  const source = scenarios.find((item: { industry: string }) => item.industry === "Logistics");
  const response = await request.post(`/api/scenarios/${source.id}/example`, {
    data: { teamId: team.id },
  });
  expect(response.ok()).toBeTruthy();
  const session = (await response.json()) as {
    id: string;
    shareToken: string;
    hazards: Array<{ id: string }>;
  };
  const prisma = new PrismaClient();
  try {
    await prisma.kytSession.update({
      where: { id: session.id },
      data: { workflowVersion: 1 },
    });
  } finally {
    await prisma.$disconnect();
  }
  return { session, team, source };
}

test("enforces vote limits and cross-session relations", async ({ page }) => {
  await signUp(page.request, "Integrity Facilitator");
  const first = await workedSession(page.request, "First Integrity Team");
  const secondResponse = await page.request.post(`/api/scenarios/${first.source.id}/example`, {
    data: { teamId: first.team.id },
  });
  const second = await secondResponse.json();
  const prisma = new PrismaClient();
  try {
    await prisma.kytSession.update({
      where: { id: second.id },
      data: { workflowVersion: 1 },
    });
  } finally {
    await prisma.$disconnect();
  }
  await page.request.post(`/api/sessions/${first.session.id}/hazards`, {
    data: {
      body: "The aisle corner is blind, and the operator enters without stopping, resulting in a collision.",
    },
  });
  const firstState = await (await page.request.get(`/api/sessions/${first.session.id}`)).json();
  for (const hazard of firstState.hazards.slice(0, 3))
    expect(
      (await page.request.post(`/api/sessions/${first.session.id}/hazards/${hazard.id}/vote`)).ok(),
    ).toBeTruthy();
  const fourthVote = await page.request.post(
    `/api/sessions/${first.session.id}/hazards/${firstState.hazards[3].id}/vote`,
  );
  expect(fourthVote.status()).toBe(409);
  const crossSession = await page.request.post(`/api/sessions/${second.id}/measures`, {
    data: { hazardId: firstState.hazards[0].id, title: "Invalid cross-session control" },
  });
  expect(crossSession.status()).toBe(400);
});

test("share-token joining creates membership but preserves facilitator-only controls", async ({
  browser,
  page,
}) => {
  await signUp(page.request, "Invitation Facilitator");
  const { session } = await workedSession(page.request, "Invitation Team");
  const outsiderContext: BrowserContext = await browser.newContext();
  const outsider = await outsiderContext.newPage();
  await signUp(outsider.request, "Invited Member");
  const join = await outsider.request.post(`/api/sessions/${session.id}/join`, {
    data: { token: session.shareToken },
  });
  expect(join.ok()).toBeTruthy();
  const joined = await join.json();
  expect(joined.viewer.role).toBe("member");
  const facilitatorOnly = await outsider.request.patch(
    `/api/sessions/${session.id}/hazards/${joined.hazards[0].id}/key`,
    { data: { isKey: false } },
  );
  expect(facilitatorOnly.status()).toBe(403);
  await outsiderContext.close();
});
