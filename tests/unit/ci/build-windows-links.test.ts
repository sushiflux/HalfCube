// engine/scripts/build-windows.ps1 never deletes a build folder that is a link: it stops before anything is built, says what to do, and what the link leads to stays.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = join(import.meta.dirname, "..", "..", "..", "engine", "scripts", "build-windows.ps1");

describe.skipIf(process.platform !== "win32")("a build folder that is a link", () => {
  let dir: string, elsewhere: string;

  // An engine folder with nothing in it but the script; what looks for the compiler is left out, so the script ends at the first thing it would build.
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "build-links-"));
    elsewhere = join(dir, "elsewhere");
    for (const folder of ["elsewhere", "engine/scripts", "engine/_build", "engine/_deps/occt-src"]) mkdirSync(join(dir, folder), { recursive: true });
    copyFileSync(script, join(dir, "engine/scripts/build-windows.ps1"));
    writeFileSync(join(dir, "engine/scripts/vsenv.ps1"), "function cmake { throw 'cmake was called' }\n");
    writeFileSync(join(dir, "engine/_deps/occt-src/.halfcube-pin"), "pin\n");
    writeFileSync(join(elsewhere, "OpenCASCADEConfig.cmake"), "# kept\n");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const run = (...args: string[]) => {
    const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(dir, "engine/scripts/build-windows.ps1"), ...args], { encoding: "utf8", windowsHide: true });
    // PowerShell breaks long messages into lines.
    return { status: r.status, output: `${r.stdout}${r.stderr}`.replaceAll(/\s+/g, " ") };
  };
  const link = (name: string) => {
    const at = join(dir, "engine/_build", name);
    symlinkSync(elsewhere, at, "junction");
    return at;
  };

  it("is refused for the OCCT installation, and the message names -OcctDir", () => {
    const at = link("occt-windows-install");
    const { status, output } = run();
    expect(status).not.toBe(0);
    expect(output).toContain("is a link to");
    expect(output).toContain("-OcctDir");
    expect(output).not.toContain("cmake was called");
    expect(lstatSync(at).isSymbolicLink()).toBe(true);
    expect(existsSync(join(elsewhere, "OpenCASCADEConfig.cmake"))).toBe(true);
  }, 30_000);

  it("is refused for the engine's own build folder with -Clean", () => {
    const at = link("mine");
    const { status, output } = run("-OcctDir", elsewhere, "-BuildName", "mine", "-Clean");
    expect(status).not.toBe(0);
    expect(output).toContain("is a link to");
    expect(lstatSync(at).isSymbolicLink()).toBe(true);
    expect(existsSync(join(elsewhere, "OpenCASCADEConfig.cmake"))).toBe(true);
  }, 30_000);

  it("an ordinary build folder is still deleted with -Clean", () => {
    const at = join(dir, "engine/_build/mine");
    mkdirSync(at);
    const { output } = run("-OcctDir", elsewhere, "-BuildName", "mine", "-Clean");
    expect(output).toContain("cmake was called");
    expect(existsSync(at)).toBe(false);
  }, 30_000);
});
