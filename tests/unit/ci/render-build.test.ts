// The picture program (Cycles) in .github/workflows/ci.yml. The job cannot run here, so these tests read the workflow as text and hold it to what the
// package depends on: the program is built from checked sources and packed with the engine, its libraries come from a cache whose key follows the
// pinned sources, a pull request writes no cache. The key script itself is run.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const read = (path: string) => readFileSync(join(repoRoot, path), "utf8").replace(/\r\n/g, "\n");
const workflow = read(".github/workflows/ci.yml");
const windows = workflow.slice(workflow.indexOf("\n  windows:\n"), workflow.indexOf("\n  web:\n"));
/** The steps of the Windows job by name, each with its text. */
const steps = new Map(windows.split(/\n {6}- (?=name: |uses: )/).slice(1).map((s) => [/^name: (.+)/.exec(s)?.[1] ?? s.split("\n")[0]!, s]));
const step = (name: string): string => {
  const found = steps.get(name);
  if (found === undefined) throw new Error(`step "${name}" not found in the job windows`);
  return found;
};
const indented = (text: string, key: string) => new RegExp(`${key}: \\|\\n((?: {12}.+\\n?)+)`).exec(text)?.[1]?.trim().split(/\s+/);

describe("the picture program in the Windows job", () => {
  it("is built after the engine and packed with it, in this order", () => {
    const order = [
      "Build engine and run C++ unit tests", "Picture program cache key", "Restore the libraries of the picture program", "Fetch the sources of the picture program (pinned commits and checksums)",
      "Build the picture program", "Save the libraries of the picture program", "Draw a small picture", "Keep the engine and the picture program for the release job",
    ];
    const names = [...steps.keys()];
    expect(names.filter((n) => order.includes(n))).toEqual(order);
    expect(step("Build the picture program")).toContain("render/scripts/build-windows.ps1 -Install");
    expect(step("Fetch the sources of the picture program (pinned commits and checksums)")).toContain("fetch-deps.ps1 -Group render");
    for (const name of [order[3]!, order[4]!, order[6]!]) expect(step(name)).toMatch(/timeout-minutes: \d+/);
  });

  it("restores and saves the same folders under the same key", () => {
    const restore = step("Restore the libraries of the picture program"), save = step("Save the libraries of the picture program");
    const key = (s: string) => /key: (.+)/.exec(s)?.[1];
    expect(indented(restore, "path")).toEqual(["render/_build/prefix", "render/_build/stamps", "render/_build/inputs"]);
    expect(indented(save, "path")).toEqual(indented(restore, "path"));
    expect(key(restore)).toBe("render-${{ steps.render-key.outputs.key }}-msvc${{ steps.key.outputs.msvc }}");
    expect(key(save)).toBe(key(restore));
  });

  it("a pull request writes no cache in this job and sees no secret", () => {
    const saving = [...steps.values()].filter((s) => s.includes("actions/cache/save@"));
    expect(saving).toHaveLength(2);
    for (const s of saving) expect(/^ {8}if: (.+)$/m.exec(s)?.[1]).toMatch(/github\.event_name != 'pull_request'/);
    expect(windows).not.toMatch(/secrets\.|github\.token|actions\/cache@/);
    expect(workflow).not.toContain("pull_request_target");
  });

  it("the test names the picture step asks for exist", () => {
    const pattern = /-t "([^"]+)"/.exec(step("Draw a small picture"))?.[1] ?? "";
    const tests = read("tests/unit/render/render-cycles.test.ts");
    for (const part of pattern.split("|")) expect(tests).toContain(part);
    expect(pattern).not.toBe("");
  });
});

describe("render-key.mjs", () => {
  let dir: string;
  const run = (root: string) => spawnSync(process.execPath, [join(root, "scripts/ci/render-key.mjs")], { encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: "" } });
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "render-key-"));
    for (const f of ["scripts/ci/render-key.mjs", "third_party/manifest.json", "render/scripts/build-windows.ps1", "engine/scripts/vsenv.ps1"]) {
      mkdirSync(join(dir, f, ".."), { recursive: true });
      copyFileSync(join(repoRoot, f), join(dir, f));
    }
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const change = (file: string, edit: (text: string) => string) => {
    const path = join(dir, file), before = readFileSync(path, "utf8");
    writeFileSync(path, edit(before));
    const result = run(dir);
    writeFileSync(path, before);
    return result;
  };

  it("follows the pinned sources and the build script, and nothing else in the manifest", () => {
    const key = run(dir).stdout.trim();
    expect(key).toMatch(/^windows-[0-9a-f]{16}$/);
    expect(run(repoRoot).stdout.trim()).toBe(key);
    const manifest = JSON.parse(read("third_party/manifest.json")) as { components: { id: string; fetch: { commit: string } }[] };
    const commit = manifest.components.find((c) => c.id === "openexr")!.fetch.commit;
    expect(change("third_party/manifest.json", (t) => t.replace(commit, "0".repeat(40))).stdout.trim()).not.toBe(key);
    expect(change("render/scripts/build-windows.ps1", (t) => `${t}\n# more`).stdout.trim()).not.toBe(key);
    expect(change("third_party/manifest.json", (t) => t.replace('"$comment": "', '"$comment": "x')).stdout.trim()).toBe(key);
  });

  it("fails when a component has no commit or checksum", () => {
    const r = change("third_party/manifest.json", (t) => t.replace(/("ref": "v3\.1\.20\.0",\s*"commit": ")[0-9a-f]+/, "$1main"));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("openimageio");
  });
});
