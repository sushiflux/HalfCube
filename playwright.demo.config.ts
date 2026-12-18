// Browser tests of the demo (Playwright, the installed Microsoft Edge, without a window): `npm run test:demo`. The global setup builds the page into
// _build/demo-e2e with the engine that has the test commands, and serves it on a free port. Separate from the program's suite (playwright.config.ts).
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/demo/specs",
  outputDir: "_build/demo-e2e/test-results",
  globalSetup: "./tests/demo/support/global-setup.ts",
  forbidOnly: process.env.CI !== undefined,
  retries: 0,
  workers: 2,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["json", { outputFile: "_build/demo-e2e/report.json" }]],
  use: { channel: "msedge", headless: true, viewport: { width: 1440, height: 900 }, actionTimeout: 15_000, acceptDownloads: true, trace: "retain-on-failure" },
});
