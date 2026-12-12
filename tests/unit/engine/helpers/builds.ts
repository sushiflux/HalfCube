// Where the engine builds live and whether they are there. A test that needs a missing build is skipped with the
// reason in its name, so a fresh checkout without engine builds still gets a green run.
import { existsSync } from "node:fs";
import { describe } from "vitest";
import { dirname, join } from "node:path";
import { repoRoot } from "../../../../config/build-info.ts";

const exeName = process.platform === "win32" ? "halfcube-engine.exe" : "halfcube-engine";
const build = join(repoRoot, "engine", "_build");

/** Native engine built with test commands (diagnostics.crash, diagnostics.hang); override with HC_ENGINE_TESTING_EXE. */
export const nativeTestingExe = process.env.HC_ENGINE_TESTING_EXE ?? join(build, "windows-release-testing", "bin", exeName);
/** Native release engine; override with HC_ENGINE_RELEASE_EXE. */
export const nativeReleaseExe = process.env.HC_ENGINE_RELEASE_EXE ?? join(build, "windows-release", "bin", exeName);

const launcherName = process.platform === "win32" ? "halfcube-engine-sandbox.exe" : "halfcube-engine-sandbox";

/**
 * The sandbox launcher next to an engine build, as the desktop starts it (engine-path.ts), or undefined when the build has
 * none (older than the sandbox, or not Windows) or HC_ENGINE_NO_SANDBOX is set. The engine tests run through it when it is
 * there, so crash codes, kills and restarts are checked the way the program meets them.
 */
export function launcherFor(exe: string): { exe: string; args: string[] } | undefined {
  if (process.env.HC_ENGINE_NO_SANDBOX) return undefined;
  const launcher = join(dirname(exe), launcherName);
  return existsSync(launcher) ? { exe: launcher, args: [] } : undefined;
}

/** Reason to skip when the testing build has no sandbox launcher, otherwise false. */
export const skipUnlessSandbox =
  skipUnlessNativeTestingReason() || (launcherFor(nativeTestingExe) ? false : `no sandbox launcher next to ${nativeTestingExe} (or HC_ENGINE_NO_SANDBOX set)`);

function skipUnlessNativeTestingReason(): string | false {
  return process.platform !== "win32" || !existsSync(nativeTestingExe) ? `native testing build missing (${nativeTestingExe})` : false;
}

/** Reason to skip when the build is missing, otherwise false (the shape describe(..., { skip }) wants). */
export const skipUnlessNativeTesting = process.platform !== "win32" || !existsSync(nativeTestingExe) ? `native testing build missing (${nativeTestingExe})` : false;
export const skipUnlessNativeRelease = process.platform !== "win32" || !existsSync(nativeReleaseExe) ? `native release build missing (${nativeReleaseExe})` : false;

/**
 * describe() that is skipped, with the reason in its name, when a build is missing. Pass one of the skipUnless values.
 */
export function describeUnless(skip: string | false, name: string, body: () => void): void {
  const run = skip === false ? describe : describe.skip;
  run(`${name}${skip ? ` [skipped: ${skip}]` : ""}`, body);
}
