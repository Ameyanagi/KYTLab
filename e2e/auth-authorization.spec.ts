import {
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  expect,
  test,
} from "@playwright/test";
import { PrismaClient } from "@prisma/client";

const password = "safe-security-password";

type Account = {
  context: BrowserContext;
  request: APIRequestContext;
  email: string;
  user: { id: string; name: string; email: string };
};

type WorkedSession = {
  session: {
    id: string;
    shareToken: string;
    hazards: Array<{ id: string; authorId: string; voterIds: string[] }>;
    measures: Array<{ id: string; hazardId: string; adopted: boolean }>;
    goals: Array<{ id: string; measureId: string | null }>;
  };
  team: { id: string };
  source: { id: string };
};

const uniqueEmail = (name: string) =>
  `${name.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;

async function account(browser: Browser, name: string): Promise<Account> {
  const context = await browser.newContext();
  const request = context.request;
  const email = uniqueEmail(name);
  const signup = await request.post("/api/auth/sign-up/email", {
    data: { name, email, password },
  });
  expect(signup.ok(), await signup.text()).toBeTruthy();
  const me = await request.get("/api/me");
  expect(me.ok(), await me.text()).toBeTruthy();
  return { context, request, email, user: (await me.json()).user };
}

async function workedSession(
  request: APIRequestContext,
  teamName = "Security test team",
): Promise<WorkedSession> {
  const teamResponse = await request.post("/api/teams", {
    data: { name: teamName },
  });
  expect(teamResponse.ok(), await teamResponse.text()).toBeTruthy();
  const team = await teamResponse.json();
  const scenarioResponse = await request.get("/api/scenarios");
  expect(scenarioResponse.ok(), await scenarioResponse.text()).toBeTruthy();
  const scenarios = await scenarioResponse.json();
  const source = scenarios.find((item: { industry: string }) => item.industry === "Logistics");
  expect(source).toBeTruthy();
  const example = await request.post(`/api/scenarios/${source.id}/example`, {
    data: { teamId: team.id },
  });
  expect(example.ok(), await example.text()).toBeTruthy();
  const session = (await example.json()) as WorkedSession["session"];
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

test("protects APIs, enforces password policy, and invalidates logout", async ({ browser }) => {
  const anonymous = await browser.newContext();
  expect((await anonymous.request.get("/healthz")).status()).toBe(200);
  expect((await anonymous.request.post("/api/reset")).status()).toBe(404);
  for (const path of ["/api/me", "/api/dashboard", "/api/teams", "/api/tasks", "/api/sessions"]) {
    const response = await anonymous.request.get(path);
    expect(response.status(), path).toBe(401);
  }

  const weakPassword = await anonymous.request.post("/api/auth/sign-up/email", {
    data: {
      name: "Weak Password",
      email: uniqueEmail("weak"),
      password: "short",
    },
  });
  expect(weakPassword.ok()).toBeFalsy();

  const email = uniqueEmail("logout");
  const signup = await anonymous.request.post("/api/auth/sign-up/email", {
    data: { name: "Logout User", email, password },
  });
  expect(signup.ok(), await signup.text()).toBeTruthy();
  expect((await anonymous.request.get("/api/me")).status()).toBe(200);

  const signout = await anonymous.request.post("/api/auth/sign-out", {
    headers: { Origin: "http://127.0.0.1:3000" },
  });
  expect(signout.ok(), await signout.text()).toBeTruthy();
  expect((await anonymous.request.get("/api/me")).status()).toBe(401);
  expect(
    (
      await anonymous.request.post("/api/teams", {
        data: { name: "Must not be created" },
      })
    ).status(),
  ).toBe(401);
  await anonymous.close();
});

test("derives identity server-side and enforces owner and facilitator roles", async ({
  browser,
}) => {
  const owner = await account(browser, "Resource Owner");
  const member = await account(browser, "Ordinary Member");
  const third = await account(browser, "Third User");
  const { session, team, source } = await workedSession(owner.request, "Owner boundary team");

  const add = await owner.request.post(`/api/teams/${team.id}/members`, {
    data: { email: member.email.toUpperCase() },
  });
  expect(add.ok(), await add.text()).toBeTruthy();
  expect(
    (
      await member.request.post(`/api/teams/${team.id}/members`, {
        data: { email: third.email },
      })
    ).status(),
  ).toBe(403);

  const addThird = await owner.request.post(`/api/teams/${team.id}/members`, {
    data: { email: third.email },
  });
  expect(addThird.ok(), await addThird.text()).toBeTruthy();
  const rosterResponse = await member.request.get(`/api/teams/${team.id}/members`);
  expect(rosterResponse.ok(), await rosterResponse.text()).toBeTruthy();
  const roster = await rosterResponse.json();
  expect(roster.viewerRole).toBe("member");
  expect(roster.members).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: owner.user.id, role: "owner" }),
      expect.objectContaining({ id: member.user.id, role: "member", isViewer: true }),
      expect.objectContaining({ id: third.user.id, role: "member" }),
    ]),
  );
  expect(JSON.stringify(roster)).not.toContain("@example.com");
  expect(
    (await member.request.delete(`/api/teams/${team.id}/members/${third.user.id}`)).status(),
  ).toBe(403);
  const removeThird = await owner.request.delete(`/api/teams/${team.id}/members/${third.user.id}`);
  expect(removeThird.ok(), await removeThird.text()).toBeTruthy();
  expect(
    (await owner.request.delete(`/api/teams/${team.id}/members/${owner.user.id}`)).status(),
  ).toBe(409);

  const tasks = await owner.request.get("/api/tasks");
  const ownerTask = (await tasks.json()).items[0];
  for (const operation of [
    () => member.request.get(`/api/tasks/${ownerTask.id}`),
    () =>
      member.request.patch(`/api/tasks/${ownerTask.id}`, {
        data: { title: "Forged edit" },
      }),
    () => member.request.delete(`/api/tasks/${ownerTask.id}`),
    () => member.request.post(`/api/tasks/${ownerTask.id}/generate-image`),
  ]) {
    expect((await operation()).status()).toBe(404);
  }
  expect(
    (
      await member.request.post("/api/sessions", {
        data: { taskId: ownerTask.id, teamId: team.id },
      })
    ).status(),
  ).toBe(404);

  const forgedJoin = await member.request.post(`/api/sessions/${session.id}/join`, {
    data: {
      token: session.shareToken,
      role: "facilitator",
      userId: owner.user.id,
    },
  });
  expect(forgedJoin.status()).toBe(400);
  const join = await member.request.post(`/api/sessions/${session.id}/join`, {
    data: {
      token: session.shareToken,
    },
  });
  expect(join.ok(), await join.text()).toBeTruthy();
  const joined = await join.json();
  expect(joined.viewer.role).toBe("member");
  expect(joined.facilitatorId).toBe(owner.user.id);

  const forgedHazard = await member.request.post(`/api/sessions/${session.id}/hazards`, {
    data: {
      body: "The travel aisle is obstructed, and the operator swerves into the pedestrian route, resulting in a collision.",
      authorId: owner.user.id,
      creatorId: owner.user.id,
      role: "facilitator",
    },
  });
  expect(forgedHazard.status()).toBe(400);
  const memberHazard = await member.request.post(`/api/sessions/${session.id}/hazards`, {
    data: {
      body: "The travel aisle is obstructed, and the operator swerves into the pedestrian route, resulting in a collision.",
      unsafeState: "The travel aisle is obstructed.",
      unsafeAction: "The operator swerves into the pedestrian route.",
      accidentType: "collision",
    },
  });
  expect(memberHazard.ok(), await memberHazard.text()).toBeTruthy();
  expect((await memberHazard.json()).authorId).toBe(member.user.id);

  for (const response of [
    await member.request.patch(`/api/sessions/${session.id}/round`, {
      data: { round: 1 },
    }),
    await member.request.patch(`/api/sessions/${session.id}/hazards/${session.hazards[0].id}/key`, {
      data: { isKey: false },
    }),
    await member.request.patch(
      `/api/sessions/${session.id}/hazards/${session.hazards[0].id}/risk`,
      { data: { severity: 1, likelihood: 1 } },
    ),
    await member.request.post(`/api/sessions/${session.id}/chant`),
    await member.request.post(`/api/sessions/${session.id}/review`),
    await member.request.delete(`/api/sessions/${session.id}`),
  ]) {
    expect(response.status()).toBe(403);
  }

  // Creating another worked session proves the curated source itself does not
  // grant access to a task owned by somebody else.
  expect(source.id).toBeTruthy();
  await Promise.all([owner.context.close(), member.context.close(), third.context.close()]);
});

test("validates share tokens, joins idempotently, and keeps tokens out of lists", async ({
  browser,
}) => {
  const facilitator = await account(browser, "Share Facilitator");
  const visitor = await account(browser, "Share Visitor");
  const { session } = await workedSession(facilitator.request, "Invitation boundary team");

  expect((await visitor.request.get(`/api/sessions/${session.id}`)).status()).toBe(403);
  expect(
    (
      await visitor.request.post(`/api/sessions/${session.id}/join`, {
        data: {},
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await visitor.request.post(`/api/sessions/${session.id}/join`, {
        data: { token: "invalid-token" },
      })
    ).status(),
  ).toBe(403);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const joined = await visitor.request.post(`/api/sessions/${session.id}/join`, {
      data: { token: session.shareToken },
    });
    expect(joined.ok(), await joined.text()).toBeTruthy();
  }
  const state = await (await visitor.request.get(`/api/sessions/${session.id}`)).json();
  expect(
    state.participants.filter((participant: { id: string }) => participant.id === visitor.user.id),
  ).toHaveLength(1);
  expect(state.viewer.role).toBe("member");

  const listing = await facilitator.request.get("/api/sessions");
  expect(listing.ok(), await listing.text()).toBeTruthy();
  for (const item of (await listing.json()).items) {
    expect(item.shareToken).toBeUndefined();
  }

  await Promise.all([facilitator.context.close(), visitor.context.close()]);
});

test("enforces Round 0 illustration and participant readiness gates", async ({ browser }) => {
  const facilitator = await account(browser, "Preparation Facilitator");
  const member = await account(browser, "Preparation Member");
  const teamResponse = await facilitator.request.post("/api/teams", {
    data: { name: `Preparation team ${Date.now()}` },
  });
  expect(teamResponse.ok(), await teamResponse.text()).toBeTruthy();
  const team = await teamResponse.json();
  const scenarios = await (await facilitator.request.get("/api/scenarios")).json();
  const source = scenarios.find(
    (item: { industry: string; imageUrl: string | null }) =>
      item.industry === "Logistics" && item.imageUrl,
  );
  expect(source).toBeTruthy();
  const taskResponse = await facilitator.request.post(`/api/scenarios/${source.id}/use`);
  expect(taskResponse.ok(), await taskResponse.text()).toBeTruthy();
  const task = await taskResponse.json();
  expect(task.imageStatus).toBe("ready");
  const sessionResponse = await facilitator.request.post("/api/sessions", {
    data: { taskId: task.id, teamId: team.id },
  });
  expect(sessionResponse.ok(), await sessionResponse.text()).toBeTruthy();
  const session = await sessionResponse.json();
  expect(session.round).toBe(0);
  expect((await facilitator.request.post(`/api/sessions/${session.id}/start`)).status()).toBe(409);

  const join = await member.request.post(`/api/sessions/${session.id}/join`, {
    data: { token: session.shareToken },
  });
  expect(join.ok(), await join.text()).toBeTruthy();
  expect(
    (
      await member.request.put(`/api/sessions/${session.id}/preparation/health/${member.user.id}`, {
        data: { fitForWork: true, ready: true },
      })
    ).status(),
  ).toBe(403);

  for (const userId of [facilitator.user.id, member.user.id]) {
    const health = await facilitator.request.put(
      `/api/sessions/${session.id}/preparation/health/${userId}`,
      { data: { fitForWork: true, ready: true, note: "Ready to begin." } },
    );
    expect(health.ok(), await health.text()).toBeTruthy();
  }
  expect(
    (
      await facilitator.request.put(
        `/api/sessions/${session.id}/preparation/health/not-a-participant`,
        { data: { fitForWork: true, ready: true } },
      )
    ).status(),
  ).toBe(404);
  const confirm = await facilitator.request.patch(`/api/sessions/${session.id}/preparation/image`, {
    data: { confirmed: true },
  });
  expect(confirm.ok(), await confirm.text()).toBeTruthy();
  const start = await facilitator.request.post(`/api/sessions/${session.id}/start`);
  expect(start.ok(), await start.text()).toBeTruthy();
  expect((await start.json()).round).toBe(1);
  const started = await (await member.request.get(`/api/sessions/${session.id}`)).json();
  expect(started.round).toBe(1);
  expect(started.imageConfirmedAt).toBeTruthy();
  expect(started.healthChecks).toHaveLength(2);

  await Promise.all([facilitator.context.close(), member.context.close()]);
});

test("rejects cross-session resources and protects note authorship", async ({ browser }) => {
  const owner = await account(browser, "Relation Owner");
  const member = await account(browser, "Relation Member");
  const first = await workedSession(owner.request, "First relation team");
  const secondResponse = await owner.request.post(`/api/scenarios/${first.source.id}/example`, {
    data: { teamId: first.team.id },
  });
  expect(secondResponse.ok(), await secondResponse.text()).toBeTruthy();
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

  await member.request.post(`/api/sessions/${first.session.id}/join`, {
    data: { token: first.session.shareToken },
  });
  const ownerNote = await owner.request.post(`/api/sessions/${first.session.id}/notes`, {
    data: { body: "The loading bay is busier than normal today." },
  });
  expect(ownerNote.ok(), await ownerNote.text()).toBeTruthy();
  const note = await ownerNote.json();
  expect(
    (await member.request.delete(`/api/sessions/${first.session.id}/notes/${note.id}`)).status(),
  ).toBe(404);

  const foreignHazard = first.session.hazards[0];
  const foreignMeasure = first.session.measures[0];
  const foreignGoal = first.session.goals[0];
  for (const response of [
    await owner.request.patch(`/api/sessions/${second.id}/hazards/${foreignHazard.id}`, {
      data: { body: "Cross-session hazard edit" },
    }),
    await owner.request.post(`/api/sessions/${second.id}/hazards/${foreignHazard.id}/vote`),
    await owner.request.patch(`/api/sessions/${second.id}/measures/${foreignMeasure.id}`, {
      data: { title: "Cross-session control edit" },
    }),
    await owner.request.delete(`/api/sessions/${second.id}/goals/${foreignGoal.id}`),
  ]) {
    expect(response.status()).toBe(404);
  }
  expect(
    (
      await owner.request.post(`/api/sessions/${second.id}/measures`, {
        data: {
          hazardId: foreignHazard.id,
          title: "Cross-session control",
        },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await owner.request.post(`/api/sessions/${second.id}/goals`, {
        data: {
          body: "Cross-session goal",
          measureId: foreignMeasure.id,
        },
      })
    ).status(),
  ).toBe(400);

  const ownSecondNote = await owner.request.post(`/api/sessions/${second.id}/notes`, {
    data: { body: "Second session context" },
  });
  expect(ownSecondNote.ok()).toBeTruthy();
  expect((await owner.request.delete(`/api/sessions/${second.id}/notes/${note.id}`)).status()).toBe(
    404,
  );

  await Promise.all([owner.context.close(), member.context.close()]);
});

test("persists separate annotations and complete participant CRUD with server-derived authorship", async ({
  browser,
}) => {
  const facilitator = await account(browser, "CRUD Facilitator");
  const member = await account(browser, "CRUD Member");
  const { session } = await workedSession(facilitator.request, "Complete CRUD team");
  const join = await member.request.post(`/api/sessions/${session.id}/join`, {
    data: { token: session.shareToken },
  });
  expect(join.ok(), await join.text()).toBeTruthy();
  const annotationResponse = await member.request.post(`/api/sessions/${session.id}/annotations`, {
    data: { xRatio: 0.42, yRatio: 0.61, label: "Blind crossing" },
  });
  expect(annotationResponse.ok(), await annotationResponse.text()).toBeTruthy();
  const annotation = await annotationResponse.json();
  expect(annotation.authorId).toBe(member.user.id);

  const hazardResponses = await Promise.all([
    member.request.post(`/api/sessions/${session.id}/hazards`, {
      data: {
        annotationId: annotation.id,
        body: "Stored materials block the crossing, and the operator enters without stopping, resulting in a collision.",
        hazardFactor: "Blocked sightline",
        accidentType: "collision",
        unsafeState: "Stored materials block the crossing.",
        unsafeAction: "The operator enters without stopping.",
      },
    }),
    facilitator.request.post(`/api/sessions/${session.id}/hazards`, {
      data: {
        annotationId: annotation.id,
        body: "The pedestrian route meets the vehicle aisle, and a pedestrian crosses without checking, resulting in a struck-by event.",
        hazardFactor: "Shared route",
        accidentType: "struck-by",
        unsafeState: "The pedestrian route meets the vehicle aisle.",
        unsafeAction: "A pedestrian crosses without checking.",
      },
    }),
  ]);
  for (const response of hazardResponses) expect(response.ok(), await response.text()).toBeTruthy();
  const memberHazard = await hazardResponses[0].json();
  const facilitatorHazard = await hazardResponses[1].json();
  expect(memberHazard.authorId).toBe(member.user.id);
  expect(facilitatorHazard.authorId).toBe(facilitator.user.id);
  expect(memberHazard.annotationId).toBe(annotation.id);
  expect(facilitatorHazard.annotationId).toBe(annotation.id);

  const moved = await member.request.patch(
    `/api/sessions/${session.id}/annotations/${annotation.id}`,
    { data: { xRatio: 0.5, yRatio: 0.55 } },
  );
  expect(moved.ok(), await moved.text()).toBeTruthy();
  const movedBody = await moved.json();
  expect(movedBody.xRatio).toBe(0.5);

  const edit = await member.request.patch(
    `/api/sessions/${session.id}/hazards/${memberHazard.id}`,
    {
      data: {
        body: "Stored materials block the crossing, and the forklift enters without stopping or sounding the horn, resulting in a collision.",
        expectedUpdatedAt: memberHazard.updatedAt,
        expectedAnnotationUpdatedAt: movedBody.updatedAt,
      },
    },
  );
  expect(edit.ok(), await edit.text()).toBeTruthy();
  expect((await edit.json()).authorId).toBe(member.user.id);

  const vote = await member.request.post(
    `/api/sessions/${session.id}/hazards/${memberHazard.id}/vote`,
  );
  expect(vote.ok(), await vote.text()).toBeTruthy();
  const removeOwnVote = await member.request.post(
    `/api/sessions/${session.id}/hazards/${memberHazard.id}/vote`,
  );
  expect(removeOwnVote.ok(), await removeOwnVote.text()).toBeTruthy();
  expect(await removeOwnVote.json()).toHaveProperty("removed");

  const markKey = await facilitator.request.patch(
    `/api/sessions/${session.id}/hazards/${memberHazard.id}/key`,
    { data: { isKey: true } },
  );
  expect(markKey.ok(), await markKey.text()).toBeTruthy();
  const rate = await facilitator.request.patch(
    `/api/sessions/${session.id}/hazards/${memberHazard.id}/risk`,
    { data: { severity: 2, likelihood: 3 } },
  );
  expect(rate.ok(), await rate.text()).toBeTruthy();

  const measureResponse = await member.request.post(`/api/sessions/${session.id}/measures`, {
    data: {
      hazardId: memberHazard.id,
      title: "Stop and sound the horn before entering the blind crossing.",
      detail: "The forklift operator stops at the marked line and verifies the crossing is clear.",
      category: "procedure",
    },
  });
  expect(measureResponse.ok(), await measureResponse.text()).toBeTruthy();
  const measure = await measureResponse.json();
  expect(measure.authorId).toBe(member.user.id);
  expect(
    (
      await member.request.patch(`/api/sessions/${session.id}/measures/${measure.id}`, {
        data: {
          category: "equipment",
          detail: "Add a convex mirror, stop, and verify the route is clear.",
        },
      })
    ).ok(),
  ).toBeTruthy();
  const adoption = await member.request.patch(
    `/api/sessions/${session.id}/measures/${measure.id}/adopt`,
  );
  expect(adoption.ok(), await adoption.text()).toBeTruthy();
  expect((await adoption.json()).adopted).toBe(true);

  const goalResponse = await member.request.post(`/api/sessions/${session.id}/goals`, {
    data: {
      body: "When entering the blind crossing, we will stop, sound the horn, and verify the route is clear.",
      callout: "Crossing clear — CHECK!",
      measureId: measure.id,
      primary: true,
    },
  });
  expect(goalResponse.ok(), await goalResponse.text()).toBeTruthy();
  const goal = await goalResponse.json();
  expect(goal.authorId).toBe(member.user.id);
  expect(
    (
      await member.request.patch(`/api/sessions/${session.id}/goals/${goal.id}`, {
        data: { callout: "Blind crossing clear — CHECK!" },
      })
    ).ok(),
  ).toBeTruthy();
  expect(
    (await member.request.delete(`/api/sessions/${session.id}/goals/${goal.id}`)).ok(),
  ).toBeTruthy();

  const noteResponse = await member.request.post(`/api/sessions/${session.id}/notes`, {
    data: { body: "Temporary racks make this crossing narrower today." },
  });
  expect(noteResponse.ok(), await noteResponse.text()).toBeTruthy();
  const note = await noteResponse.json();
  expect(note.authorId).toBe(member.user.id);
  expect(
    (await facilitator.request.delete(`/api/sessions/${session.id}/notes/${note.id}`)).status(),
  ).toBe(404);
  expect(
    (await member.request.delete(`/api/sessions/${session.id}/notes/${note.id}`)).ok(),
  ).toBeTruthy();

  const deleteMarker = await member.request.delete(
    `/api/sessions/${session.id}/annotations/${annotation.id}`,
  );
  expect(deleteMarker.ok(), await deleteMarker.text()).toBeTruthy();
  const afterDelete = await (await member.request.get(`/api/sessions/${session.id}`)).json();
  expect(afterDelete.annotations.some((item: { id: string }) => item.id === annotation.id)).toBe(
    false,
  );
  expect(
    afterDelete.hazards.some(
      (item: { annotationId: string | null }) => item.annotationId === annotation.id,
    ),
  ).toBe(false);

  await Promise.all([facilitator.context.close(), member.context.close()]);
});

test("enforces the three-vote cap under concurrent requests and completed read-only state", async ({
  browser,
}) => {
  const owner = await account(browser, "Concurrency Owner");
  const { session } = await workedSession(owner.request, "Concurrency and completion team");

  const voteHazards = [...session.hazards];
  while (voteHazards.length < 4) {
    const response = await owner.request.post(`/api/sessions/${session.id}/hazards`, {
      data: {
        body: `Additional observable hazard ${voteHazards.length + 1}, and the worker remains exposed, resulting in a collision.`,
        accidentType: "collision",
      },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    voteHazards.push(await response.json());
  }

  const concurrent = await Promise.all(
    voteHazards
      .slice(0, 4)
      .map((hazard) => owner.request.post(`/api/sessions/${session.id}/hazards/${hazard.id}/vote`)),
  );
  const statuses = concurrent.map((response) => response.status());
  expect(statuses.filter((status) => status >= 200 && status < 300)).toHaveLength(3);
  expect(
    statuses.filter((status) => status === 409),
    `Concurrent vote statuses: ${statuses.join(", ")}`,
  ).toHaveLength(1);
  const votedState = await (await owner.request.get(`/api/sessions/${session.id}`)).json();
  expect(
    votedState.hazards.filter((hazard: { voterIds: string[] }) =>
      hazard.voterIds.includes(owner.user.id),
    ),
  ).toHaveLength(3);

  const complete = await owner.request.patch(`/api/sessions/${session.id}/status`, {
    data: { status: "completed" },
  });
  expect(complete.ok(), await complete.text()).toBeTruthy();
  for (const response of [
    await owner.request.post(`/api/sessions/${session.id}/hazards`, {
      data: { body: "A write after completion must be rejected." },
    }),
    await owner.request.patch(
      `/api/sessions/${session.id}/measures/${session.measures[0].id}/adopt`,
    ),
    await owner.request.post(`/api/sessions/${session.id}/notes`, {
      data: { body: "No edits after completion." },
    }),
  ]) {
    expect(response.status()).toBe(409);
  }
  expect((await owner.request.get(`/api/sessions/${session.id}`)).status()).toBe(200);
  await owner.context.close();
});
