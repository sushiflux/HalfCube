// The load measurements (large assemblies). Not part of the test suite: the suite's config only looks into tests/e2e/specs.
// See README.md in this folder.
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "*.perf.ts",
  outputDir: "../../_build/perf/test-results",
  globalSetup: "../e2e/support/global-setup.ts",
  // One program at a time: processor and graphics card must not be shared while times are taken.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 900_000,
  reporter: [["list"]],
});
