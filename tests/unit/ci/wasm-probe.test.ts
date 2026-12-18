// The WebAssembly compile probe (job "engine-wasm" in .github/workflows/ci.yml). It cannot run here, so these tests read
// the workflow and the build scripts as text and hold them to what the probe depends on: the container image is pinned the same way
// everywhere, the OCCT cache key follows the real build options, the job ships nothing and is not part of the release gate yet.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = join(import.meta.dirname, "..", "..", "..");
const read = (path: string) => readFileSync(join(repoRoot, path), "utf8").replace(/\r\n/g, "\n");
const workflow = read(".github/workflows/ci.yml");
const dockerScript = read("engine/docker/wasm-build.sh");
const ciScript = read("scripts/ci/build-wasm-linux.sh");
const psScript = read("engine/scripts/build-wasm.ps1");
const cmake = read("engine/CMakeLists.txt");

/** The text of one job (from its key to the next job key). */
function job(name: string): string {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  if (start < 0) throw new Error(`job ${name} not found`);
  const rest = workflow.slice(start + 1);
  const next = /\n {2}[A-Za-z][\w-]*:\n/.exec(rest.slice(name.length + 4));
  return next ? rest.slice(0, name.length + 4 + next.index) : rest;
}

const imagePattern = /emscripten\/emsdk:(\d+\.\d+\.\d+)@sha256:([0-9a-f]{64})/;

describe("the container image", () => {
  const inWorkflow = imagePattern.exec(workflow);
  const inScript = imagePattern.exec(psScript);

  it("is pinned by tag and digest, the same in the workflow and in the local script", () => {
    expect(inWorkflow).not.toBeNull();
    expect(inScript).not.toBeNull();
    expect(inScript?.[0]).toBe(inWorkflow?.[0]);
  });

  it("is named in the cache key suffix, so a new image never reuses an OCCT built with the old compiler", () => {
    const key = /EMSDK_KEY: (emsdk-(\d+\.\d+\.\d+)-([0-9a-f]{8}))\n/.exec(workflow);
    expect(key?.[2]).toBe(inWorkflow?.[1]);
    expect(inWorkflow?.[2]?.startsWith(key?.[3] ?? "no key")).toBe(true);
  });
});

describe("the job engine-wasm", () => {
  const text = job("engine-wasm");

  it("pins every action to a commit", () => {
    const uses = [...text.matchAll(/uses: (\S+)/g)].map((m) => m[1] ?? "");
    expect(uses.length).toBeGreaterThanOrEqual(4);
    expect(uses.filter((u) => !/@[0-9a-f]{40}$/.test(u))).toEqual([]);
  });

  it("only reads: no write permission, no checkout credentials, nothing published", () => {
    expect(text).not.toMatch(/permissions:/);
    expect(text).toContain("persist-credentials: false");
    expect(text).not.toMatch(/gh release|upload-artifact[\s\S]*halfcube-engine\.(wasm|mjs)|secrets\./);
  });

  it("builds through the CI script and caches the static OCCT under a key made from the real build options", () => {
    expect(text).toContain("bash scripts/ci/build-wasm-linux.sh");
    expect(text).toContain("node scripts/ci/occt-key.mjs wasm");
    expect(text).toContain("path: engine/_build/occt-wasm-install");
    expect(text.match(/key: occt-\$\{\{ steps\.key\.outputs\.key \}\}-\$\{\{ env\.EMSDK_KEY \}\}/g)).toHaveLength(2);
  });

  it("runs only on a manual start and gates neither ci-ok nor the release build (Windows only for now, 2026-12-14)", () => {
    expect(text).toContain("if: github.event_name == 'workflow_dispatch'");
    expect(job("ci-ok")).toContain("needs: [windows, web]");
    expect(job("ci-ok")).not.toContain("engine-wasm");
    expect(job("release-build")).not.toContain("engine-wasm");
  });
});

describe("the build scripts", () => {
  it("run the probe without tests, test commands and licence files, and ship nothing", () => {
    expect(dockerScript).toContain("-DHALFCUBE_BUILD_TESTS=OFF");
    // Only the engine of the browser demo leaves out the file formats and comes with the licence texts; CI never asks for it.
    const [common, demoOnly] = dockerScript.replace(/^#.*\n/gm, "").split('if [ "${DEMO:-0}" = 1 ]; then\n');
    expect(common).not.toMatch(/licen[cs]es/i);
    expect(demoOnly).toContain("/work/out/licenses");
    expect(dockerScript).toContain('EXCHANGE=ON; MAX_MEMORY=4GB; [ "${DEMO:-0}" = 1 ] && EXCHANGE=OFF && MAX_MEMORY=2GB');
    expect(`${ciScript}${workflow}`).not.toMatch(/\bDEMO=|-Demo\b/);
    expect(ciScript).toContain('-e TEST_COMMANDS=0');
  });

  it("hand a freshly built OCCT out even when the engine build fails, so the cache step can save the 20 minute part", () => {
    expect(ciScript).toContain("if [ -d /work/occt-build ] && [ -f /work/occt-install/.halfcube-occt ]; then");
    expect(ciScript).not.toMatch(/"\$code" = 0 \] && \[ -d \/work\/occt-build/);
    // The move into the cache folder happens before the script reports the failure of the container.
    expect(ciScript.indexOf('mv "$out/occt-install" "$occt_install"')).toBeGreaterThan(0);
    expect(ciScript.indexOf('mv "$out/occt-install" "$occt_install"')).toBeLessThan(ciScript.indexOf("the build in the container failed"));
  });

  it("give OCCT the flags the engine is compiled with", () => {
    expect(dockerScript).toContain('OCCT_CXX_FLAGS="-include mutex -fwasm-exceptions -UOCC_CONVERT_SIGNALS"');
    expect(cmake).toContain("set(HC_PLATFORM_FLAGS -fwasm-exceptions -UOCC_CONVERT_SIGNALS)");
  });

  it("have the engine CMake file build main_wasm.cpp for Emscripten only and leave the native targets alone", () => {
    expect(cmake).toMatch(/if\(EMSCRIPTEN\)\n\s+add_executable\(halfcube-engine src\/platform\/main_wasm\.cpp\)/);
    expect(cmake).toContain("add_executable(halfcube-engine src/platform/main_native.cpp)");
    expect(cmake).toContain("if(HALFCUBE_BUILD_TESTS AND NOT EMSCRIPTEN)");
    expect(cmake).toContain("if(UNIX AND NOT EMSCRIPTEN)");
  });
});

describe("occt-key.mjs wasm", () => {
  it("prints a key made from the pinned commit and a hash of the WebAssembly OCCT options", () => {
    const r = spawnSync(process.execPath, [join(repoRoot, "scripts", "ci", "occt-key.mjs"), "wasm"], { encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toMatch(/^wasm-[0-9a-f]{8}-[0-9a-f]{12}$/);
  });
});
