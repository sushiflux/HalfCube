// Where the Electron main process finds the native engine, the folder of the Chromium session data, and the file the
// installer writes for the first start. Pure functions of their inputs, so they are tested without Electron.
//
// ENGINE LAYOUT IN THE INSTALLED PROGRAM (contract with the installer script):
//   <install folder>\current\resources\engine\halfcube-engine.exe
//   <install folder>\current\resources\engine\halfcube-engine-sandbox.exe   the launcher, which starts the engine and the picture program
//   <install folder>\current\resources\engine\halfcube-render.exe           the picture program (render-path.ts)
//   <install folder>\current\resources\engine\*.dll          the OCCT libraries (TK*.dll), those of the picture program, the Visual C++ runtime
// The files come from engine\_build\windows-release\bin\ and go flat into resources\engine\; scripts\build-installer.ps1 names each of
// them. The licence texts are in the page (licenses\*.txt). The engine is looked up at
// process.resourcesPath + "\engine" and never anywhere else when the program is packaged: no environment variable can
// redirect it. Other platforms use the same folder with the executable name "halfcube-engine" (no .exe).
//
// IN DEVELOPMENT (program not packaged), in this order:
//   1. HALFCUBE_ENGINE_EXE (full path), for tests and for trying another build
//   2. engine\_build\windows-release\bin\halfcube-engine.exe
//   3. engine\_build\windows-release-testing\bin\halfcube-engine.exe (has diagnostics.crash and diagnostics.hang)
//
// THE SANDBOX (Windows): the engine is started through halfcube-engine-sandbox.exe next to it (built by the engine's CMake,
// engine/src/sandbox/sandbox_policy.hpp), which runs it in an AppContainer with a job object. In the installed program the
// launcher is part of the installation and nothing can turn it off; a missing launcher is a damaged installation. In
// development HALFCUBE_ENGINE_SANDBOX switches it: "0" or "off" starts the engine directly (debugging), "low" skips the
// AppContainer (tests of the fallback), HALFCUBE_ENGINE_SANDBOX_MEMORY_MB sets the memory limit; a build folder without the
// launcher (older than the sandbox) starts the engine directly with a note in the log.
// PROFILES: the installed program passes --installed, so its engine runs in the AppContainer profile "<product>.Engine",
// which its uninstall deletes (installer/app/entry.cjs). Development and test runs pass nothing and get "<product>.Engine.Dev",
// so an uninstall never deletes the profile of a running test, and a test never touches the installed program's profile.
// Linux and macOS: TODO(sandbox-linux) the engine starts directly until the launcher exists there.
import { dirname, join, resolve } from "node:path";
import { NATIVE_EXECUTABLE } from "../../app/src/engine/generated/protocol.ts";
import { branding } from "../../app/src/branding.ts";

export interface EnginePathInput {
  packaged: boolean;
  /** process.resourcesPath of the running program. */
  resourcesPath: string;
  /** The repository root (two folders above the built main.cjs). Only used when not packaged. */
  repoRoot: string;
  platform: NodeJS.Platform;
  env: Readonly<Record<string, string | undefined>>;
  /** Whether a file exists; injected so tests need no real files. */
  exists: (path: string) => boolean;
}

/** How the engine is started: through the sandbox launcher (with its arguments), or directly and why. */
export type EngineSandbox = { kind: "on"; launcher: string; args: string[] } | { kind: "off"; reason: string };

export type EnginePathResult = { ok: true; exe: string; source: string; sandbox: EngineSandbox } | { ok: false; message: string; details: string };

export function executableName(platform: NodeJS.Platform): string {
  return platform === "win32" ? `${NATIVE_EXECUTABLE}.exe` : NATIVE_EXECUTABLE;
}

/** File name of the sandbox launcher that lies next to the engine. */
export function sandboxExecutableName(platform: NodeJS.Platform): string {
  return platform === "win32" ? `${NATIVE_EXECUTABLE}-sandbox.exe` : `${NATIVE_EXECUTABLE}-sandbox`;
}

/** Smallest and largest memory limit the launcher accepts (MiB); engine/src/sandbox/sandbox_policy.hpp has the same numbers. */
export const SANDBOX_MIN_MEMORY_MB = 256;
export const SANDBOX_MAX_MEMORY_MB = 1048576;

/** Decides how the engine at `exe` is started (see THE SANDBOX above). Pure: the file check is injected. */
export function resolveEngineSandbox(input: {
  packaged: boolean;
  platform: NodeJS.Platform;
  env: Readonly<Record<string, string | undefined>>;
  exe: string;
  exists: (path: string) => boolean;
}): { ok: true; sandbox: EngineSandbox } | { ok: false; message: string; details: string } {
  if (input.platform !== "win32") {
    // TODO(sandbox-linux): seccomp-bpf and namespaces (or Landlock) when Linux is taken up.
    return { ok: true, sandbox: { kind: "off", reason: `the engine sandbox exists on Windows only so far (${input.platform})` } };
  }
  const switchValue = input.packaged ? undefined : input.env.HALFCUBE_ENGINE_SANDBOX?.trim().toLowerCase();
  if (switchValue === "0" || switchValue === "off") {
    return { ok: true, sandbox: { kind: "off", reason: "turned off with HALFCUBE_ENGINE_SANDBOX (development only)" } };
  }
  const launcher = join(dirname(input.exe), sandboxExecutableName(input.platform));
  if (!input.exists(launcher)) {
    if (input.packaged) {
      return {
        ok: false,
        message: `The engine's sandbox program is missing from the installation (expected at ${launcher}). Reinstall ${branding.name}.`,
        details: `Looked for: ${launcher}`,
      };
    }
    return { ok: true, sandbox: { kind: "off", reason: `no sandbox launcher next to the engine (${launcher}); the build is older than the sandbox` } };
  }
  const args: string[] = [];
  if (input.packaged) {
    args.push("--installed");
  } else {
    if (switchValue === "low") args.push("--no-appcontainer");
    const memory = input.env.HALFCUBE_ENGINE_SANDBOX_MEMORY_MB?.trim();
    if (memory && /^\d+$/.test(memory)) {
      const mb = Number(memory);
      if (mb >= SANDBOX_MIN_MEMORY_MB && mb <= SANDBOX_MAX_MEMORY_MB) args.push(`--memory-mb=${mb}`);
    }
  }
  return { ok: true, sandbox: { kind: "on", launcher, args } };
}

export function resolveEngineExecutable(input: EnginePathInput): EnginePathResult {
  const name = executableName(input.platform);
  const candidates: { path: string; source: string }[] = [];
  if (input.packaged) {
    candidates.push({ path: join(input.resourcesPath, "engine", name), source: "installed program" });
  } else {
    const override = input.env.HALFCUBE_ENGINE_EXE;
    if (override) candidates.push({ path: resolve(override), source: "HALFCUBE_ENGINE_EXE" });
    else {
      const build = join(input.repoRoot, "engine", "_build");
      candidates.push(
        { path: join(build, "windows-release", "bin", name), source: "release build" },
        { path: join(build, "windows-release-testing", "bin", name), source: "testing build (release build not found)" },
      );
    }
  }
  for (const c of candidates) {
    if (!input.exists(c.path)) continue;
    const sandbox = resolveEngineSandbox({ packaged: input.packaged, platform: input.platform, env: input.env, exe: c.path, exists: input.exists });
    if (!sandbox.ok) return sandbox;
    return { ok: true, exe: c.path, source: c.source, sandbox: sandbox.sandbox };
  }
  return {
    ok: false,
    message: input.packaged
      ? `The engine program is missing from the installation (expected at ${candidates[0]?.path}). Reinstall ${branding.name}.`
      : `The engine program was not found. Build it with engine/scripts/build-windows.ps1 or set HALFCUBE_ENGINE_EXE.`,
    details: `Looked for: ${candidates.map((c) => c.path).join("; ")}`,
  };
}

/**
 * Folder for Chromium's caches and other session data. On Windows the local application data folder, so nothing of it
 * lands in the roaming profile and the uninstaller removes it with the program (Velopack deletes
 * %LOCALAPPDATA%\<product>). Returns null when the default (inside userData) should stay: other platforms, programs
 * that are not packaged, and runs with their own HALFCUBE_USER_DATA folder (tests).
 */
export function sessionDataDir(input: {
  packaged: boolean;
  platform: NodeJS.Platform;
  env: Readonly<Record<string, string | undefined>>;
  productName: string;
}): string | null {
  if (!input.packaged || input.platform !== "win32" || input.env.HALFCUBE_USER_DATA) return null;
  const local = input.env.LOCALAPPDATA;
  if (!local) return null;
  return join(local, input.productName, "session");
}

/**
 * Folder for what the user made that has no file of its own and must outlast the program folder: the calculated films. It lies
 * beside the program folder, not in it (%LOCALAPPDATA%\<product> Data), because Velopack replaces %LOCALAPPDATA%\<product> as a
 * whole when it installs over an installation and empties it on uninstall. installer/setup/SetupLayout.cs DataDir names the same
 * folder. Returns null in the cases of sessionDataDir, where the session data folder is used (development, tests).
 */
export function localDataDir(input: Parameters<typeof sessionDataDir>[0]): string | null {
  const session = sessionDataDir(input);
  return session === null ? null : join(dirname(dirname(session)), `${input.productName} Data`);
}

/** Path of the installer's first-start file: %APPDATA%\<product>\setup-choices.json (the roaming folder). */
export function setupChoicesPath(input: {
  appData: string;
  productName: string;
  packaged: boolean;
  env: Readonly<Record<string, string | undefined>>;
}): string {
  // Only an unpackaged program (development, tests) may read the file from somewhere else.
  const override = !input.packaged ? input.env.HALFCUBE_SETUP_CHOICES_FILE : undefined;
  return override ? resolve(override) : join(input.appData, input.productName, "setup-choices.json");
}
