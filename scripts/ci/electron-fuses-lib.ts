// Electron fuses of the packaged program: the policy, and the functions that set and read it back.
// The command line is scripts/ci/electron-fuses.ts (used by scripts/build-installer.ps1); the tests use this file.
//
// Fuses are flags inside the Electron executable itself. They apply to the packaged copy only: the Electron of node_modules that
// "scripts\dev.ps1" and the end-to-end tests launch keeps its defaults (Playwright needs the inspect arguments to attach).
//
//   RunAsNode off                             ELECTRON_RUN_AS_NODE=1 would turn the signed program into a plain Node interpreter
//   EnableNodeOptionsEnvironmentVariable off  NODE_OPTIONS (for example --require) is not read
//   EnableNodeCliInspectArguments off         --inspect and --inspect-brk do not open a debugger port
//   OnlyLoadAppFromAsar on                    only resources\app.asar is loaded, never a loose resources\app folder next to it
//   EnableEmbeddedAsarIntegrityValidation on  app.asar must match the hash embedded in the exe (the packager writes it on Windows)
//
// The last two only work together: with integrity validation on, a changed app.asar does not start, and with OnlyLoadAppFromAsar on
// it cannot be bypassed by an unpacked app folder. They protect against tampering only once the installation folder cannot be written
// by other programs or the exe is signed (code signing).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { flipFuses, FuseState, FuseV1Options, FuseVersion, getCurrentFuseWire } from "@electron/fuses";

/** The fuses this program sets, by name. Every other fuse stays as Electron ships it. */
export const REQUIRED_FUSES: ReadonlyArray<{ readonly option: FuseV1Options; readonly name: string; readonly enabled: boolean }> = [
  { option: FuseV1Options.RunAsNode, name: "RunAsNode", enabled: false },
  { option: FuseV1Options.EnableNodeOptionsEnvironmentVariable, name: "EnableNodeOptionsEnvironmentVariable", enabled: false },
  { option: FuseV1Options.EnableNodeCliInspectArguments, name: "EnableNodeCliInspectArguments", enabled: false },
  { option: FuseV1Options.OnlyLoadAppFromAsar, name: "OnlyLoadAppFromAsar", enabled: true },
  { option: FuseV1Options.EnableEmbeddedAsarIntegrityValidation, name: "EnableEmbeddedAsarIntegrityValidation", enabled: true },
];

/** Sets the fuses of REQUIRED_FUSES in the Electron executable `exe`. Returns how many copies of the fuse wire were changed. */
export async function applyFuses(exe: string): Promise<number> {
  const config: Record<string, unknown> = { version: FuseVersion.V1 };
  for (const f of REQUIRED_FUSES) config[f.option] = f.enabled;
  return flipFuses(exe, config as Parameters<typeof flipFuses>[1]);
}

/** The fuses of `exe` by name: "enabled", "disabled", "removed" or "inherit" (never set by the build). */
export async function readFuses(exe: string): Promise<Record<string, string>> {
  const wire = await getCurrentFuseWire(exe);
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(wire)) {
    if (key === "version") continue;
    const name = FuseV1Options[Number(key)] ?? `Fuse${key}`;
    out[name] = value === FuseState.ENABLE ? "enabled" : value === FuseState.DISABLE ? "disabled" : value === FuseState.REMOVED ? "removed" : "inherit";
  }
  return out;
}

/** Differences between the fuses of `exe` and REQUIRED_FUSES; an empty list means the executable is set as required. */
export async function checkFuses(exe: string): Promise<string[]> {
  const problems: string[] = [];
  let current: Record<string, string>;
  try {
    current = await readFuses(exe);
  } catch (e) {
    return [`${exe}: the fuses cannot be read (${e instanceof Error ? e.message : String(e)})`];
  }
  for (const f of REQUIRED_FUSES) {
    const want = f.enabled ? "enabled" : "disabled";
    const have = current[f.name];
    if (have !== want) problems.push(`${f.name} is ${have ?? "missing"}, expected ${want}`);
  }
  return problems;
}

/** SHA-256 of the JSON header of an asar archive, the value Electron compares with the one embedded in the exe. */
export function asarHeaderHash(asarFile: string): string {
  const buf = readFileSync(asarFile);
  // Layout: pickle of the header size (4 bytes length, 4 bytes value), then the pickled header string (4 bytes payload length,
  // 4 bytes string length, the JSON text).
  const stringLength = buf.readUInt32LE(12);
  const header = buf.subarray(16, 16 + stringLength);
  return createHash("sha256").update(header).digest("hex");
}

/**
 * Checks the application folder of a packaged program: resources\app.asar exists, no loose resources\app folder exists next to it, and
 * the integrity entry embedded in the exe carries the hash of that asar header.
 */
export function checkAsar(appDir: string, exe: string): string[] {
  const problems: string[] = [];
  const asar = join(appDir, "resources", "app.asar");
  if (!existsSync(asar)) return [`${asar} is missing: the program is not packed as an asar archive`];
  if (existsSync(join(appDir, "resources", "app"))) problems.push("a loose resources\\app folder exists next to app.asar");
  const hash = asarHeaderHash(asar);
  // The packager writes [{"file":"resources\\app.asar","alg":"SHA256","value":"<hex>"}] as a resource of the exe (Windows).
  const entry = Buffer.from(`"file":"resources\\\\app.asar","alg":"SHA256","value":"${hash}"`);
  if (!readFileSync(exe).includes(entry)) problems.push(`the exe carries no integrity entry for the current app.asar (header hash ${hash})`);
  return problems;
}

/** The program's executable inside an application folder: the only .exe at its top level. */
export function findMainExe(appDir: string): string {
  const exes = readdirSync(appDir).filter((n) => n.toLowerCase().endsWith(".exe") && statSync(join(appDir, n)).isFile());
  const [only] = exes;
  if (exes.length !== 1 || only === undefined) throw new Error(`${appDir}: exactly one .exe is expected at the top level, found ${exes.length}: ${exes.join(", ") || "none"}`);
  return join(appDir, only);
}
