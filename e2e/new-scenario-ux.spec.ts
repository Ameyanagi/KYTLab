import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { expect, type Page, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

const password = "safe-scenario-ux-password";
const uniqueEmail = () =>
  `scenario-ux-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;

async function signUp(page: Page) {
  const response = await page.request.post("/api/auth/sign-up/email", {
    data: {
      name: "Scenario UX Facilitator",
      email: uniqueEmail(),
      password,
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

test.beforeEach(async ({ page }) => {
  await signUp(page);
});

test("keeps the concise setup guide optional and explicitly reopenable", async ({ page }) => {
  await page.goto("/tasks/new");

  const activity = page.getByLabel("Work activity", { exact: true });
  const situation = page.getByLabel("Situation description", { exact: true });
  await expect(activity).toBeVisible();
  await expect(activity).toHaveAttribute("required", "");
  await expect(situation).toBeVisible();
  await expect(situation).toHaveAttribute("required", "");
  await expect(page.getByLabel("Visual style", { exact: true })).toHaveValue("illustration");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("button", { name: "Show setup guide" }).click();
  const guide = page.getByRole("dialog");
  await expect(guide).toBeVisible();
  await expect(guide.getByLabel("Step 1 of 3")).toBeVisible();
  const guideCopy = (await guide.innerText()).replaceAll(/\s+/g, " ").trim();
  expect(guideCopy.length).toBeLessThanOrEqual(650);

  const disableAutomaticGuide = guide.getByRole("checkbox", {
    name: "Don’t show automatically",
  });
  await disableAutomaticGuide.check();
  await guide.getByRole("button", { name: "Close setup guide" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.reload();
  await expect(activity).toBeVisible();
  await expect(situation).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("button", { name: "Show setup guide" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("prefills required fields from a selected scenario template", async ({ page }) => {
  await page.goto("/tasks/new");
  const activity = page.getByLabel("Work activity", { exact: true });
  const situation = page.getByLabel("Situation description", { exact: true });
  await expect(activity).toHaveValue("");
  await expect(situation).toHaveValue("");

  await page.getByRole("button", { name: "Start from a template" }).click();
  const picker = page.getByRole("dialog", { name: /template/i });
  await expect(picker).toBeVisible();
  const templateOptions = picker.getByRole("button", {
    name: /^(?!Close|Cancel).+/i,
  });
  expect(await templateOptions.count()).toBeGreaterThan(0);
  await templateOptions.first().click();

  await expect(activity).not.toHaveValue("");
  await expect(situation).not.toHaveValue("");
});

test("ships a pre-generated illustration for every worked English scenario", async ({ page }) => {
  const response = await page.request.get("/api/scenarios");
  expect(response.ok()).toBeTruthy();
  const scenarios = (await response.json()) as Array<{
    title: string;
    imageUrl: string | null;
    visualStyle: string;
    modelAnswers: {
      hazards: string[];
      keyHazard: string;
      controls: string[];
      goal: string;
      callout: string;
    };
  }>;
  expect(scenarios).toHaveLength(7);
  expect(scenarios.map((scenario) => scenario.title)).toEqual(
    expect.arrayContaining([
      "Clearing a jammed factory conveyor",
      "Diluting concentrated acid in a chemistry experiment",
      "Filtering cooking oil in a commercial kitchen",
    ]),
  );
  for (const scenario of scenarios) {
    expect(scenario.visualStyle).toBe("illustration");
    expect(scenario.imageUrl).toMatch(/^\/scenarios\/[a-z0-9-]+\.webp$/);
    expect(scenario.modelAnswers.hazards.length, scenario.title).toBeGreaterThanOrEqual(3);
    expect(scenario.modelAnswers.hazards, scenario.title).toContain(
      scenario.modelAnswers.keyHazard,
    );
    expect(scenario.modelAnswers.controls.length, scenario.title).toBeGreaterThanOrEqual(3);
    expect(scenario.modelAnswers.goal, scenario.title).not.toHaveLength(0);
    expect(scenario.modelAnswers.callout, scenario.title).toMatch(/CHECK!$/);
    const image = await page.request.get(scenario.imageUrl as string);
    expect(image.status(), scenario.title).toBe(200);
    expect(image.headers()["content-type"], scenario.title).toContain("image/webp");
  }

  await page.goto("/scenarios");
  const cards = page.locator(".library-grid article");
  await expect(cards).toHaveCount(7);
  const images = cards.getByRole("img");
  await expect(images).toHaveCount(7);
  for (let index = 0; index < (await images.count()); index += 1) {
    await expect
      .poll(() => images.nth(index).evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0);
  }
});

test("supports a replaceable PNG, JPEG, or WebP reference image", async ({ page }) => {
  await page.goto("/tasks/new");
  const imageInput = page.getByLabel("Use an existing image", { exact: true });
  await expect(imageInput).toHaveAttribute(
    "accept",
    /(?=.*image\/png)(?=.*image\/jpeg)(?=.*image\/webp)/,
  );

  const webpFixture = resolve(process.cwd(), "apps/web/public/worksite-realistic.webp");
  await imageInput.setInputFiles(webpFixture);
  await expect(page.getByRole("button", { name: "Replace image" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove image" })).toBeVisible();

  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Replace image" }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles(webpFixture);
  await expect(page.getByRole("button", { name: "Remove image" })).toBeVisible();

  await page.getByRole("button", { name: "Remove image" }).click();
  await expect(page.getByRole("button", { name: "Remove image" })).toHaveCount(0);
  await expect(imageInput).toBeAttached();
});

test("persists a private reference image and selected visual style", async ({ page }) => {
  const created = await page.request.post("/api/tasks", {
    data: {
      title: "Reference image test",
      situation: "A worker prepares equipment in a shared work area.",
      visualStyle: "photorealistic",
      deferImageGeneration: true,
    },
  });
  expect(created.status()).toBe(201);
  const task = (await created.json()) as { id: string };
  const fixturePath = resolve(process.cwd(), "apps/web/public/worksite-realistic.webp");

  const uploaded = await page.request.post(`/api/tasks/${task.id}/source-image`, {
    multipart: {
      image: {
        name: "existing-worksite.webp",
        mimeType: "image/webp",
        buffer: await readFile(fixturePath),
      },
    },
  });
  expect(uploaded.status()).toBe(201);
  await expect(uploaded.json()).resolves.toMatchObject({
    id: task.id,
    sourceImageName: "existing-worksite.webp",
    imageGenerationMode: "source_image",
  });

  const detail = await page.request.get(`/api/tasks/${task.id}`);
  expect(detail.ok()).toBeTruthy();
  const detailBody = await detail.json();
  expect(detailBody).toMatchObject({
    id: task.id,
    visualStyle: "photorealistic",
    sourceImageName: "existing-worksite.webp",
  });
  expect(detailBody.sourceImageKey).toBeUndefined();

  const removed = await page.request.delete(`/api/tasks/${task.id}/source-image`);
  expect(removed.ok()).toBeTruthy();
  await expect(removed.json()).resolves.toMatchObject({
    sourceImageUrl: null,
    sourceImageName: null,
    imageGenerationMode: "prompt",
  });
  expect((await page.request.delete(`/api/tasks/${task.id}`)).ok()).toBeTruthy();
});

test("shows a completed generated illustration on the scenario page", async ({ page }) => {
  const created = await page.request.post("/api/tasks", {
    data: {
      title: "Completed illustration display",
      situation: "A worker prepares equipment in a shared work area.",
      deferImageGeneration: true,
    },
  });
  expect(created.status()).toBe(201);
  const task = (await created.json()) as { id: string };
  const imageKey = `task-${task.id}-v1.png`;
  const imagePath = resolve(process.cwd(), "apps/api/storage", imageKey);
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const prisma = new PrismaClient();
  try {
    await mkdir(resolve(process.cwd(), "apps/api/storage"), { recursive: true });
    await writeFile(imagePath, png);
    await prisma.task.update({
      where: { id: task.id },
      data: {
        imageUrl: `/api/files/${imageKey}`,
        imageStatus: "ready",
        imageVersion: 1,
      },
    });

    const response = await page.request.get(`/api/files/${imageKey}`);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/png");

    await page.goto(`/tasks/${task.id}`);
    const illustration = page.getByRole("img", {
      name: "Worksite illustration for Completed illustration display. A worker prepares equipment in a shared work area.",
    });
    await expect(illustration).toBeVisible();
    await expect
      .poll(() => illustration.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0);
  } finally {
    await page.request.delete(`/api/tasks/${task.id}`).catch(() => undefined);
    await prisma.$disconnect();
    await rm(imagePath, { force: true });
  }
});

test("shows the illustration to the owner of a duplicated shared scenario", async ({
  browser,
  page,
}) => {
  const created = await page.request.post("/api/tasks", {
    data: {
      title: "Shared illustration source",
      situation: "A worker prepares equipment in a shared work area.",
      deferImageGeneration: true,
    },
  });
  expect(created.status()).toBe(201);
  const source = (await created.json()) as { id: string; shareToken: string };
  const imageKey = `task-${source.id}-v1.png`;
  const imagePath = resolve(process.cwd(), "apps/api/storage", imageKey);
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const prisma = new PrismaClient();
  const recipientContext = await browser.newContext();
  const recipient = await recipientContext.newPage();
  let duplicateId = "";
  try {
    await mkdir(resolve(process.cwd(), "apps/api/storage"), { recursive: true });
    await writeFile(imagePath, png);
    await prisma.task.update({
      where: { id: source.id },
      data: {
        imageUrl: `/api/files/${imageKey}`,
        imageStatus: "ready",
        imageVersion: 1,
      },
    });

    await signUp(recipient);
    const duplicate = await recipient.request.post(
      `/api/tasks/${source.id}/duplicate?token=${encodeURIComponent(source.shareToken)}`,
    );
    expect(duplicate.status()).toBe(200);
    const duplicateBody = (await duplicate.json()) as { id: string; imageUrl: string };
    duplicateId = duplicateBody.id;
    expect(duplicateBody.imageUrl).toBe(`/api/files/task-${duplicateId}-v1.png`);

    await recipient.goto(`/tasks/${duplicateId}`);
    const illustration = recipient.getByRole("img", {
      name: "Worksite illustration for Shared illustration source (copy). A worker prepares equipment in a shared work area.",
    });
    await expect(illustration).toBeVisible();
    await expect
      .poll(() => illustration.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0);
  } finally {
    if (duplicateId)
      await recipient.request.delete(`/api/tasks/${duplicateId}`).catch(() => undefined);
    await page.request.delete(`/api/tasks/${source.id}`).catch(() => undefined);
    await recipientContext.close();
    await prisma.$disconnect();
    await rm(imagePath, { force: true });
  }
});
