// Unit tests (Vitest). The build-time constant is fixed here so the tests do not depend on version.txt.
//
// Two groups, one after the other: first everything that only runs code, on all processors; then the tests that start the real engine or picture program or
// that hold something to a time limit, a few at a time. Next to thirty busy workers those run into their limits without anything being wrong.
import { globSync, readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

const root = import.meta.dirname;
const all = globSync("tests/unit/**/*.test.ts", { cwd: root }).map((file) => file.replaceAll("\\", "/"));

// The programs group gets 20 seconds instead of 5: starting programs and writing many files takes that much longer on a small build machine.

/** A test names one of these when it starts a program. */
const STARTS_PROGRAM = /helpers\/builds\.ts"|native-transport\.ts"|engine-host\.ts"|render-host\.ts"|from "node:child_process"/;
/** Measures how long something takes. */
const TIMED = /\bperformance\.now\(\)|Date\.now\(\) - /;
/** Reads and writes so many files that a full load brings it to its limit. */
const MANY_FILES = new Set(["tests/unit/files/source-files.test.ts", "tests/unit/film/film-store.test.ts", "tests/unit/website/demo.test.ts"]);

const quiet = all.filter((file) => {
  const text = readFileSync(join(root, file), "utf8");
  return MANY_FILES.has(file) || STARTS_PROGRAM.test(text) || TIMED.test(text);
});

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
      { extends: true, test: { ...shared, name: "programs", include: quiet, testTimeout: 20_000, maxWorkers: Math.min(8, Math.ceil(availableParallelism() / 2)), sequence: { groupOrder: 1 } } },
    ],
  },
});
