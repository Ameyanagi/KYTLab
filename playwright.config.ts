import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:3000",
    browserName: "chromium",
    launchOptions: {
      executablePath: "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "bun run dev:api",
      url: "http://127.0.0.1:3001/healthz",
      reuseExistingServer: true,
      timeout: 20_000,
    },
    {
      command: "bun run dev:web",
      url: "http://127.0.0.1:3000",
      reuseExistingServer: true,
      timeout: 20_000,
    },
  ],
});
