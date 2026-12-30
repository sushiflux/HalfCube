// The check of the room for texts in the drawing workspace (`npm run check:text-room-drawing`), in the real program. Separate from the suite: it does not
// pass or fail on what it finds, it writes it down for scripts/i18n/text-room-drawing.ts, which makes the report.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  outputDir: "../../../_build/text-room-drawing/test-results",
  globalSetup: "../support/global-setup.ts",
  fullyParallel: true,
  // A page that did not open on a busy computer is opened again.
  retries: 1,
  workers: 2,
  timeout: 420_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  use: { actionTimeout: 15_000, navigationTimeout: 30_000 },
});
