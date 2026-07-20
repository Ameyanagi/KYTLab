import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { expect, type Page, test } from "@playwright/test";

const password = "safe-service-worker-password";
const uniqueEmail = () =>
  `service-worker-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;

async function signUp(page: Page) {
  const response = await page.request.post("/api/auth/sign-up/email", {
    data: {
      name: "Service Worker Security Tester",
      email: uniqueEmail(),
      password,
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
}

test("never persists authenticated files while retaining public scenario images offline", async ({
  context,
  page,
}) => {
  await signUp(page);

  const created = await page.request.post("/api/tasks", {
    data: {
      title: "Private cache security test",
      situation: "A worker prepares equipment in a shared work area.",
      deferImageGeneration: true,
    },
  });
  expect(created.status()).toBe(201);
  const task = (await created.json()) as { id: string };
  const fixturePath = resolve(process.cwd(), "apps/web/public/worksite-realistic.webp");
  const publicImageUrl = "/scenarios/logistics-forklift.webp";

  try {
    const uploaded = await page.request.post(`/api/tasks/${task.id}/source-image`, {
      multipart: {
        image: {
          name: "private-worksite.webp",
          mimeType: "image/webp",
          buffer: await readFile(fixturePath),
        },
      },
    });
    expect(uploaded.status()).toBe(201);
    const { sourceImageUrl } = (await uploaded.json()) as { sourceImageUrl: string };

    await page.goto("/offline.html");
    await page.evaluate(async (privateImageUrl) => {
      const legacyCache = await caches.open("kytlab-worksite-images-v2");
      await legacyCache.put(privateImageUrl, new Response("private image bytes"));
      await navigator.serviceWorker.register("/sw.js");
    }, sourceImageUrl);

    await expect
      .poll(() =>
        page.evaluate(
          () => navigator.serviceWorker.controller?.scriptURL.endsWith("/sw.js") ?? false,
        ),
      )
      .toBe(true);
    await expect
      .poll(() =>
        page.evaluate(async () => !(await caches.keys()).includes("kytlab-worksite-images-v2")),
      )
      .toBe(true);

    const privateResponse = await page.evaluate(async (privateImageUrl) => {
      const response = await fetch(privateImageUrl);
      return {
        status: response.status,
        cacheControl: response.headers.get("cache-control"),
        etag: response.headers.get("etag"),
      };
    }, sourceImageUrl);
    expect(privateResponse).toMatchObject({
      status: 200,
      cacheControl: "private, no-store",
    });

    if (privateResponse.etag) {
      const notModified = await page.request.get(sourceImageUrl, {
        headers: { "If-None-Match": privateResponse.etag },
      });
      expect(notModified.status()).toBe(304);
      expect(notModified.headers()["cache-control"]).toBe("private, no-store");
    }

    const cachedUrls = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const cacheName of await caches.keys()) {
        const requests = await (await caches.open(cacheName)).keys();
        urls.push(...requests.map((request) => request.url));
      }
      return urls;
    });
    expect(cachedUrls.some((url) => new URL(url).pathname.startsWith("/api/files/"))).toBe(false);

    const publicResponse = await page.evaluate(async (url) => {
      const response = await fetch(url);
      return { status: response.status, bodySize: (await response.arrayBuffer()).byteLength };
    }, publicImageUrl);
    expect(publicResponse.status).toBe(200);
    expect(publicResponse.bodySize).toBeGreaterThan(0);
    await expect
      .poll(() =>
        page.evaluate(async (url) => {
          const cache = await caches.open("kytlab-scenario-images-v3");
          return Boolean(await cache.match(url));
        }, publicImageUrl),
      )
      .toBe(true);

    await context.setOffline(true);
    const offlinePublicResponse = await page.evaluate(async (url) => {
      const response = await fetch(url);
      return { status: response.status, bodySize: (await response.arrayBuffer()).byteLength };
    }, publicImageUrl);
    expect(offlinePublicResponse.status).toBe(200);
    expect(offlinePublicResponse.bodySize).toBeGreaterThan(0);

    const offlinePrivateResponse = await page.evaluate(async (privateImageUrl) => {
      try {
        const response = await fetch(privateImageUrl);
        return { status: response.status, bodySize: (await response.arrayBuffer()).byteLength };
      } catch {
        return null;
      }
    }, sourceImageUrl);
    expect(offlinePrivateResponse).toBeNull();
  } finally {
    await context.setOffline(false);
    await page.request.delete(`/api/tasks/${task.id}/source-image`).catch(() => undefined);
    await page.request.delete(`/api/tasks/${task.id}`).catch(() => undefined);
    await page
      .evaluate(async () => {
        for (const registration of await navigator.serviceWorker.getRegistrations())
          await registration.unregister();
        for (const cacheName of await caches.keys()) await caches.delete(cacheName);
      })
      .catch(() => undefined);
  }
});
