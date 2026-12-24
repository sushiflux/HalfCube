// Where the main process finds the picture program, and how it is started. Pure functions of their inputs, tested without Electron.
//
// INSTALLED PROGRAM: resources\engine\halfcube-render.exe, beside the engine, and nowhere else: no environment variable can redirect it.
//
// IN DEVELOPMENT, in this order:
//   1. HALFCUBE_RENDER_EXE (full path)
//   2. engine\_build\windows-release\bin\halfcube-render.exe, then the same of windows-release-testing
//   3. the stand-in for tests and development: engine\_build\<the same two>\render-standin-tests\halfcube-render.exe. It is never part of an
//      installation, and an installed program refuses it by what it says about itself (render-host.ts).
//
// It is started like the engine: by the sandbox launcher that lies beside it, which knows the two programs it may start by name
// (--program=render) and takes no path. It gets a memory limit of its own: a picture that needs more than the computer has must end the picture and not
// make everything else slow.
import { dirname, join, resolve } from "node:path";
import { branding } from "../../app/src/branding.ts";
import { NATIVE_EXECUTABLE } from "../../app/src/engine/generated/protocol.ts";
import { SANDBOX_MAX_MEMORY_MB, SANDBOX_MIN_MEMORY_MB, sandboxExecutableName, type EnginePathInput } from "./engine-path.ts";

export interface RenderPathInput extends EnginePathInput {
  /** The memory of the computer in bytes (os.totalmem). */
  totalMemory: number;
}

/** Launcher null: started directly, which happens in development only. */
export type RenderLocation = { ok: true; exe: string; source: string; launcher: { exe: string; args: string[] } | null } | { ok: false; message: string; details: string };

/** The part of the computer's memory a picture may take. */
const MEMORY_SHARE = 0.6;
const LEAST_MEMORY_MB = 2048;

export const renderExecutableName = (platform: NodeJS.Platform): string => {
  const name = NATIVE_EXECUTABLE.replace(/-engine$/, "-render");
  return platform === "win32" ? `${name}.exe` : name;
};

/** The memory limit in MiB: a share of what the computer has, never so little that no picture fits. */
export function renderMemoryLimit(totalMemory: number): number {
  const share = Number.isFinite(totalMemory) ? Math.floor((totalMemory / 1048576) * MEMORY_SHARE) : 0;
  return Math.min(SANDBOX_MAX_MEMORY_MB, Math.max(LEAST_MEMORY_MB, share));
}

export function resolveRenderProgram(input: RenderPathInput): RenderLocation {
  const name = renderExecutableName(input.platform);
  const candidates: { path: string; source: string }[] = [];
  const override = input.packaged ? undefined : input.env.HALFCUBE_RENDER_EXE;
  if (input.packaged) candidates.push({ path: join(input.resourcesPath, "engine", name), source: "installed program" });
  else if (override) candidates.push({ path: resolve(override), source: "HALFCUBE_RENDER_EXE" });
  else {
    const build = join(input.repoRoot, "engine", "_build");
    for (const [folder, source] of [["bin", "build"], ["render-standin-tests", "stand-in"]] as const)
      for (const kind of ["windows-release", "windows-release-testing"]) candidates.push({ path: join(build, kind, folder, name), source });
  }
  const found = candidates.find((c) => input.exists(c.path));
  if (!found) {
    return {
      ok: false,
      message: input.packaged
        ? `The picture program is missing from the installation (expected at ${candidates[0]!.path}). Reinstall ${branding.name}.`
        : "The picture program was not found. Build it with engine/scripts/build-windows.ps1 or set HALFCUBE_RENDER_EXE.",
      details: `Looked for: ${candidates.map((c) => c.path).join("; ")}`,
    };
  }
  const launcher = join(dirname(found.path), sandboxExecutableName(input.platform));
  if (input.platform !== "win32" || !input.exists(launcher)) {
    if (input.packaged) return { ok: false, message: `The sandbox program is missing from the installation (expected at ${launcher}). Reinstall ${branding.name}.`, details: `Looked for: ${launcher}` };
    return { ok: true, exe: found.path, source: found.source, launcher: null };
  }
  let limit = renderMemoryLimit(input.totalMemory);
  const wanted = input.packaged ? undefined : input.env.HALFCUBE_RENDER_MEMORY_MB?.trim();
  if (wanted && /^\d{1,7}$/.test(wanted) && Number(wanted) >= SANDBOX_MIN_MEMORY_MB && Number(wanted) <= SANDBOX_MAX_MEMORY_MB) limit = Number(wanted);
  return { ok: true, exe: found.path, source: found.source, launcher: { exe: launcher, args: ["--program=render", `--memory-mb=${limit}`, ...(input.packaged ? ["--installed"] : [])] } };
}
