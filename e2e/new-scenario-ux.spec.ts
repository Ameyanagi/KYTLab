import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";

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
