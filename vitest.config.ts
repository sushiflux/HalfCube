// Unit tests (Vitest). The build-time constant is fixed here so the tests do not depend on version.txt.
//
// Two groups, one after the other: first everything that only runs code, on all processors; then the tests that start the real engine or picture program or
// that hold something to a time limit, a few at a time. Next to thirty busy workers those run into their limits without anything being wrong.
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

const root = import.meta.dirname;
const all = globSync("tests/unit/**/*.test.ts", { cwd: root }).map((file) => file.replaceAll("\\", "/"));

/** A test names one of these when it starts a program. */
const STARTS_PROGRAM = /helpers\/builds\.ts"|native-transport\.ts"|engine-host\.ts"|render-host\.ts"|from "node:child_process"/;
/** Measures time, or reads and writes so many files that a full load brings it to its limit. */
const TIMED = new Set(["tests/unit/document/expression-conditions.test.ts", "tests/unit/website/demo.test.ts"]);

const quiet = all.filter((file) => TIMED.has(file) || STARTS_PROGRAM.test(readFileSync(join(root, file), "utf8")));

const shared = {
  environment: "node" as const,
  // Fixes the start language to German, independent of the machine (see the file).
  setupFiles: ["tests/unit/setup/language.ts"],
};

export default defineConfig({
  define: { __BUILD_INFO__: JSON.stringify({ id: "v2026.1.2.3.4", channel: "dev" }) },
  test: {
    projects: [
      { extends: true, test: { ...shared, name: "code", include: ["tests/unit/**/*.test.ts"], exclude: quiet, sequence: { groupOrder: 0 } } },
      { extends: true, test: { ...shared, name: "programs", include: quiet, maxWorkers: 8, sequence: { groupOrder: 1 } } },
    ],
  },
});
