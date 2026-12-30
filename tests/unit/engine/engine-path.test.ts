import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  executableName,
  localDataDir,
  resolveEngineExecutable,
  resolveEngineSandbox,
  sandboxExecutableName,
  sessionDataDir,
  setupChoicesPath,
} from "../../../desktop/src/engine-path.ts";

const base = {
  packaged: false,
  resourcesPath: "C:\\Programs\\HalfCube\\current\\resources",
  repoRoot: "G:\\work\\halfcube",
  platform: "win32" as const,
  env: {} as Record<string, string | undefined>,
};

describe("resolveEngineExecutable", () => {
  it("packaged: only resources/engine, whatever the environment says", () => {
    const wanted = join(base.resourcesPath, "engine", "halfcube-engine.exe");
    const seen: string[] = [];
    const launcher = join(base.resourcesPath, "engine", "halfcube-engine-sandbox.exe");
    const r = resolveEngineExecutable({
      ...base,
      packaged: true,
      env: { HALFCUBE_ENGINE_EXE: "C:\\evil.exe" },
      exists: (p) => (seen.push(p), p === wanted || p === launcher),
    });
    expect(r).toEqual({ ok: true, exe: wanted, source: "installed program", sandbox: { kind: "on", launcher, args: ["--installed"] } });
    expect(seen).toEqual([wanted, launcher]);
  });

  it("packaged: names the expected path when the program is missing", () => {
    const r = resolveEngineExecutable({ ...base, packaged: true, exists: () => false });
    expect(r).toMatchObject({
      ok: false,
      message: expect.stringContaining(join(base.resourcesPath, "engine", "halfcube-engine.exe")),
    });
    expect(r).toMatchObject({ message: expect.stringContaining("Reinstall") });
  });

  it("development: the release build first, the testing build as fallback", () => {
    const release = join(base.repoRoot, "engine", "_build", "windows-release", "bin", "halfcube-engine.exe");
    const testing = join(base.repoRoot, "engine", "_build", "windows-release-testing", "bin", "halfcube-engine.exe");
    expect(resolveEngineExecutable({ ...base, exists: () => true })).toMatchObject({ ok: true, exe: release, source: "release build" });
    expect(resolveEngineExecutable({ ...base, exists: (p) => p === testing })).toMatchObject({ ok: true, exe: testing });
  });

  it("development: HALFCUBE_ENGINE_EXE wins and is the only candidate", () => {
    const r = resolveEngineExecutable({ ...base, env: { HALFCUBE_ENGINE_EXE: "D:\\x\\engine.exe" }, exists: (p) => p.endsWith("engine.exe") });
    expect(r).toMatchObject({ ok: true, source: "HALFCUBE_ENGINE_EXE" });
    const missing = resolveEngineExecutable({ ...base, env: { HALFCUBE_ENGINE_EXE: "D:\\x\\engine.exe" }, exists: () => false });
    expect(missing.ok).toBe(false);
    expect(missing).toMatchObject({ ok: false, details: `Looked for: ${resolve("D:\\x\\engine.exe")}` });
  });

  it("development: lists everything it looked at when nothing exists", () => {
    const r = resolveEngineExecutable({ ...base, exists: () => false });
    expect(r).toMatchObject({
      ok: false,
      message: expect.stringContaining("build-windows.ps1"),
      details: expect.stringContaining("windows-release-testing"),
    });
    expect(r).toMatchObject({ details: expect.stringContaining(join("engine", "_build", "windows-release", "bin")) });
  });

  it("uses the executable name of the platform", () => {
    expect(executableName("win32")).toBe("halfcube-engine.exe");
    expect(executableName("linux")).toBe("halfcube-engine");
  });
});

describe("resolveEngineSandbox", () => {
  const exe = join("C:\\Programs\\HalfCube\\current\\resources", "engine", "halfcube-engine.exe");
  const launcher = join("C:\\Programs\\HalfCube\\current\\resources", "engine", "halfcube-engine-sandbox.exe");
  const all = () => true;

  it("installed program: always through the launcher next to the engine; no environment variable turns it off or weakens it", () => {
    const env = { HALFCUBE_ENGINE_SANDBOX: "0", HALFCUBE_ENGINE_SANDBOX_MEMORY_MB: "512" };
    // --installed only picks the installed program's AppContainer profile (the one its uninstall deletes); it weakens nothing.
    expect(resolveEngineSandbox({ packaged: true, platform: "win32", env, exe, exists: all })).toEqual({
      ok: true,
      sandbox: { kind: "on", launcher, args: ["--installed"] },
    });
  });

  it("development and tests: never the installed program's profile, so an uninstall cannot pull it from under a test run", () => {
    for (const env of [{}, { HALFCUBE_ENGINE_SANDBOX: "low" }, { HALFCUBE_ENGINE_SANDBOX_MEMORY_MB: "1024" }]) {
      const r = resolveEngineSandbox({ packaged: false, platform: "win32", env, exe, exists: all });
      expect({ env, r }).toMatchObject({ env, r: { ok: true, sandbox: { kind: "on" } } });
      expect(r.ok && r.sandbox.kind === "on" ? r.sandbox.args : null).not.toContain("--installed");
    }
  });

  it("installed program: a missing launcher is a damaged installation, with the expected path", () => {
    const r = resolveEngineSandbox({ packaged: true, platform: "win32", env: {}, exe, exists: (p) => p !== launcher });
    expect(r).toMatchObject({ ok: false, message: expect.stringContaining(launcher) });
    expect(r).toMatchObject({ message: expect.stringContaining("Reinstall") });
    // And resolveEngineExecutable passes that on instead of starting the engine unprotected.
    const viaPath = resolveEngineExecutable({ ...base, packaged: true, exists: (p) => p.endsWith("halfcube-engine.exe") });
    expect(viaPath).toMatchObject({ ok: false, message: expect.stringContaining("sandbox program is missing") });
  });

  it("development: HALFCUBE_ENGINE_SANDBOX=0 or off starts the engine directly (debugging)", () => {
    for (const value of ["0", "off", " OFF "]) {
      const r = resolveEngineSandbox({ packaged: false, platform: "win32", env: { HALFCUBE_ENGINE_SANDBOX: value }, exe, exists: all });
      expect(r).toMatchObject({ ok: true, sandbox: { kind: "off", reason: expect.stringContaining("HALFCUBE_ENGINE_SANDBOX") } });
    }
  });

  it("development: 'low' skips the AppContainer, the memory limit is passed when it is a valid number", () => {
    const env = { HALFCUBE_ENGINE_SANDBOX: "low", HALFCUBE_ENGINE_SANDBOX_MEMORY_MB: "1024" };
    expect(resolveEngineSandbox({ packaged: false, platform: "win32", env, exe, exists: all })).toEqual({
      ok: true,
      sandbox: { kind: "on", launcher, args: ["--no-appcontainer", "--memory-mb=1024"] },
    });
    for (const bad of ["12", "abc", "-5", "99999999", "1e3"]) {
      const r = resolveEngineSandbox({ packaged: false, platform: "win32", env: { HALFCUBE_ENGINE_SANDBOX_MEMORY_MB: bad }, exe, exists: all });
      expect({ bad, r }).toEqual({ bad, r: { ok: true, sandbox: { kind: "on", launcher, args: [] } } });
    }
  });

  it("development: a build without the launcher starts the engine directly and says why", () => {
    const r = resolveEngineSandbox({ packaged: false, platform: "win32", env: {}, exe, exists: () => false });
    expect(r).toMatchObject({ ok: true, sandbox: { kind: "off", reason: expect.stringContaining(launcher) } });
  });

  it("other platforms: no sandbox yet (Linux later)", () => {
    const r = resolveEngineSandbox({ packaged: true, platform: "linux", env: {}, exe: "/opt/halfcube/engine/halfcube-engine", exists: all });
    expect(r).toMatchObject({ ok: true, sandbox: { kind: "off", reason: expect.stringContaining("Windows only") } });
    expect(sandboxExecutableName("linux")).toBe("halfcube-engine-sandbox");
    expect(sandboxExecutableName("win32")).toBe("halfcube-engine-sandbox.exe");
  });
});

describe("sessionDataDir", () => {
  const input = { packaged: true, platform: "win32" as const, env: { LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local" }, productName: "HalfCube" };

  it("is the local product folder on a packaged Windows program", () => {
    expect(sessionDataDir(input)).toBe(join("C:\\Users\\a\\AppData\\Local", "HalfCube", "session"));
  });

  it.each([
    ["not packaged", { ...input, packaged: false }],
    ["another platform", { ...input, platform: "linux" as const }],
    ["an own user data folder (tests)", { ...input, env: { ...input.env, HALFCUBE_USER_DATA: "D:\\t" } }],
    ["no LOCALAPPDATA", { ...input, env: {} }],
  ])("keeps the default for %s", (_name, value) => {
    expect(sessionDataDir(value)).toBeNull();
  });

  it("is applied by the main process before anything else uses the session (app.setPath sessionData)", () => {
    const main = readFileSync(join(import.meta.dirname, "..", "..", "..", "desktop", "src", "main.ts"), "utf8");
    expect(main).toMatch(/const sessionDir = sessionDataDir\(\{ packaged: app\.isPackaged, platform: process\.platform, env: process\.env,/);
    expect(main).toContain('if (sessionDir) app.setPath("sessionData", sessionDir);');
    // Chromium reads the path when the first session is made: it has to come before app.whenReady() and before the window.
    expect(main.indexOf('app.setPath("sessionData"')).toBeLessThan(main.indexOf("app.whenReady()"));
  });
});

describe("localDataDir", () => {
  const input = { packaged: true, platform: "win32" as const, env: { LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local" }, productName: "HalfCube" };

  it("lies beside the program folder, not in it", () => {
    expect(localDataDir(input)).toBe(join("C:\\Users\\a\\AppData\\Local", "HalfCube Data"));
  });

  it.each([
    ["not packaged", { ...input, packaged: false }],
    ["another platform", { ...input, platform: "linux" as const }],
    ["an own user data folder (tests)", { ...input, env: { ...input.env, HALFCUBE_USER_DATA: "D:\\t" } }],
    ["no LOCALAPPDATA", { ...input, env: {} }],
  ])("is not used for %s", (_name, value) => {
    expect(localDataDir(value)).toBeNull();
  });
});

describe("setupChoicesPath", () => {
  const input = { appData: "C:\\Users\\a\\AppData\\Roaming", productName: "HalfCube", packaged: true, env: {} as Record<string, string | undefined> };

  it("is setup-choices.json in the roaming product folder", () => {
    expect(setupChoicesPath(input)).toBe(join("C:\\Users\\a\\AppData\\Roaming", "HalfCube", "setup-choices.json"));
  });

  it("accepts another file only when the program is not packaged", () => {
    const env = { HALFCUBE_SETUP_CHOICES_FILE: "D:\\t\\choices.json" };
    expect(setupChoicesPath({ ...input, packaged: false, env })).toBe(join("D:\\t\\choices.json"));
    expect(setupChoicesPath({ ...input, packaged: true, env })).toBe(join("C:\\Users\\a\\AppData\\Roaming", "HalfCube", "setup-choices.json"));
  });
});
