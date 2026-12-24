// What the linker wrote into the finished programs: Control Flow Guard (not in the engine, whose handlers for faults of the kernel it would skip), and where
// Windows looks for their DLLs (never in the current folder or in PATH).
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { nativeReleaseExe, nativeTestingExe } from "./helpers/builds.ts";

const APPLICATION_DIR = 0x200, SYSTEM32 = 0x800;
const GUARD_CF = 0x4000;

/** Two fields of a 64-bit Windows program: DllCharacteristics, and DependentLoadFlags of the load configuration. */
function hardening(file: string): { guarded: boolean; functions: bigint; loadFlags: number } {
  const b = readFileSync(file);
  const pe = b.readUInt32LE(0x3c), optional = pe + 24;
  const sections = optional + b.readUInt16LE(pe + 20);
  const address = b.readUInt32LE(optional + 112 + 10 * 8);
  for (let i = 0, at = sections; i < b.readUInt16LE(pe + 6); i++, at += 40) {
    const start = b.readUInt32LE(at + 12);
    if (address < start || address >= start + b.readUInt32LE(at + 8)) continue;
    const config = address - start + b.readUInt32LE(at + 20);
    return { guarded: (b.readUInt16LE(optional + 70) & GUARD_CF) !== 0, functions: b.readBigUInt64LE(config + 0x88), loadFlags: b.readUInt16LE(config + 0x4e) };
  }
  throw new Error(`${file} has no load configuration.`);
}

const release = dirname(nativeReleaseExe), testing = dirname(nativeTestingExe);
const programs = [
  { name: "the engine", file: join(release, "halfcube-engine.exe"), loadFlags: APPLICATION_DIR | SYSTEM32, guarded: false },
  { name: "the engine with test commands", file: join(testing, "halfcube-engine.exe"), loadFlags: APPLICATION_DIR | SYSTEM32, guarded: false },
  { name: "the sandbox launcher", file: join(release, "halfcube-engine-sandbox.exe"), loadFlags: SYSTEM32, guarded: true },
  { name: "the picture program", file: join(release, "halfcube-render.exe"), loadFlags: APPLICATION_DIR | SYSTEM32, guarded: true },
].filter(({ file }) => process.platform === "win32" && existsSync(file));

describe.skipIf(programs.length === 0)("the finished programs", () => {
  it.each(programs)("$name", ({ file, loadFlags, guarded }) => {
    const { functions, ...found } = hardening(file);
    expect({ ...found, functions: functions > 0n }).toEqual({ guarded, loadFlags, functions: guarded });
  });
});
