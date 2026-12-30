// Optional local proof of the Visual C++ runtime entry: when Visual Studio (or its Build Tools) is installed, the version
// of the runtime files that scripts/build-installer.ps1 copies must be the version pinned in the sources. Without Visual
// Studio (CI runners of other jobs, other systems) the proof is reported as not done, never silently skipped.
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileVersion } from "../ci/vc-runtime-check-lib.ts";

/** The runtime files the engine DLLs import (checked with the import tables of the built engine, not guessed). */
export const VC_RUNTIME_FILES = ["vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll", "msvcp140_2.dll", "msvcp140_atomic_wait.dll"];

export interface VcRuntimeCheck {
  /** null when nothing could be checked here. */
  problems: string[] | null;
  message: string;
}

/** The folder the runtime files ship from; engine/scripts/vsenv.ps1 decides which one. Null without Visual Studio or without that toolset. */
function redistFolder(): string | null {
  const script = join(import.meta.dirname, "..", "..", "engine", "scripts", "vsenv.ps1").replaceAll("'", "''");
  const result = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", `. '${script}' -LocateOnly; $HcVs.RuntimeDir`], { encoding: "utf8", windowsHide: true });
  const folder = result.status === 0 ? result.stdout.trim() : "";
  return folder && existsSync(folder) ? folder : null;
}

export function checkVcRuntime(pinnedVersion: string): VcRuntimeCheck {
  if (process.platform !== "win32") return { problems: null, message: "Visual C++ runtime version not checked (not Windows)." };
  const folder = redistFolder();
  if (!folder) return { problems: null, message: "Visual C++ runtime version not checked (no Visual Studio with the toolset of engine/scripts/vsenv.ps1 found)." };
  const problems: string[] = [];
  for (const name of VC_RUNTIME_FILES) {
    const file = join(folder, name);
    if (!existsSync(file)) {
      problems.push(`vcrt: ${name} is not in ${folder}.`);
      continue;
    }
    const version = fileVersion(readFileSync(file));
    if (version !== pinnedVersion) {
      problems.push(`vcrt: ${name} in the installed Visual Studio is version ${version}, third_party/notices.sources.json pins ${pinnedVersion}. Update the pinned version and third_party/licenses/vcrt-notice.txt.`);
    }
  }
  return { problems, message: `Visual C++ runtime files checked against the installed Visual Studio (${VC_RUNTIME_FILES.length} files).` };
}
