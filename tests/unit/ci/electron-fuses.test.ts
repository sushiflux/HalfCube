// The Electron fuses of the packaged program (scripts/ci/electron-fuses-lib.ts). The tests build small stand-ins for
// an Electron executable (random bytes around a fuse wire) and an asar archive, so nothing depends on a packaged build.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FuseV1Options } from "@electron/fuses";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyFuses, asarHeaderHash, checkAsar, checkFuses, findMainExe, readFuses, REQUIRED_FUSES } from "../../../scripts/ci/electron-fuses-lib.ts";

const SENTINEL = "dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX";
const ENABLE = 0x31;
const DISABLE = 0x30;
const cli = join(import.meta.dirname, "..", "..", "..", "scripts", "ci", "electron-fuses.ts");

/** A wire like the one Electron ships: RunAsNode, NODE_OPTIONS and inspect on, the asar fuses off, the rest at its own value. */
const DEFAULT_WIRE = [ENABLE, DISABLE, ENABLE, ENABLE, DISABLE, DISABLE, DISABLE, ENABLE, ENABLE];

function fakeExe(wire: number[] = DEFAULT_WIRE): Buffer {
  return Buffer.concat([Buffer.from("MZ-stand-in-"), Buffer.from(SENTINEL), Buffer.from([1, wire.length, ...wire]), Buffer.from("-tail")]);
}

/** A minimal asar archive: the pickled header size, the pickled header string, then the file data. */
function fakeAsar(header = '{"files":{"main.js":{"size":3,"offset":"0"}}}'): { file: Buffer; hash: string } {
  const text = Buffer.from(header);
  const padded = Math.ceil(text.length / 4) * 4;
  const head = Buffer.alloc(16 + padded);
  head.writeUInt32LE(4, 0);
  head.writeUInt32LE(8 + padded, 4);
  head.writeUInt32LE(4 + padded, 8);
  head.writeUInt32LE(text.length, 12);
  text.copy(head, 16);
  return { file: Buffer.concat([head, Buffer.from("abc")]), hash: createHash("sha256").update(text).digest("hex") };
}

/** The resource entry the packager writes into the exe on Windows. */
function integrityEntry(hash: string): Buffer {
  return Buffer.from(`[{"file":"resources\\\\app.asar","alg":"SHA256","value":"${hash}"}]`);
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "electron-fuses-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("the policy", () => {
  it("names exactly the five fuses of the policy, with their values", () => {
    expect(REQUIRED_FUSES.map((f) => [f.name, f.enabled])).toEqual([
      ["RunAsNode", false],
      ["EnableNodeOptionsEnvironmentVariable", false],
      ["EnableNodeCliInspectArguments", false],
      ["OnlyLoadAppFromAsar", true],
      ["EnableEmbeddedAsarIntegrityValidation", true],
    ]);
  });

  it("uses names and numbers that match the fuse library", () => {
    for (const f of REQUIRED_FUSES) expect(FuseV1Options[f.option]).toBe(f.name);
  });
});

describe("applyFuses and checkFuses", () => {
  it("reports every required fuse of an unmodified Electron as wrong", async () => {
    const exe = join(dir, "App.exe");
    writeFileSync(exe, fakeExe());
    const problems = await checkFuses(exe);
    expect(problems).toHaveLength(5);
    expect(problems).toContain("RunAsNode is enabled, expected disabled");
    expect(problems).toContain("OnlyLoadAppFromAsar is disabled, expected enabled");
    expect(problems).toContain("EnableEmbeddedAsarIntegrityValidation is disabled, expected enabled");
  });

  it("sets the five fuses and leaves every other fuse and every other byte as it was", async () => {
    const exe = join(dir, "App.exe");
    const original = fakeExe();
    writeFileSync(exe, original);
    expect(await applyFuses(exe)).toBe(1);
    expect(await checkFuses(exe)).toEqual([]);
    const state = await readFuses(exe);
    expect(state).toMatchObject({ RunAsNode: "disabled", OnlyLoadAppFromAsar: "enabled", EnableCookieEncryption: "disabled", GrantFileProtocolExtraPrivileges: "enabled" });
    const changed = readFileSync(exe);
    expect(changed.length).toBe(original.length);
    let differing = 0;
    for (let i = 0; i < original.length; i++) if (original[i] !== changed[i]) differing++;
    // RunAsNode, NODE_OPTIONS, inspect (on -> off) and OnlyLoadAppFromAsar, asar integrity (off -> on): five bytes
    expect(differing).toBe(5);
  });

  it("is idempotent", async () => {
    const exe = join(dir, "App.exe");
    writeFileSync(exe, fakeExe());
    await applyFuses(exe);
    const first = readFileSync(exe);
    await applyFuses(exe);
    expect(readFileSync(exe).equals(first)).toBe(true);
  });

  it("finds a single wrong fuse", async () => {
    const exe = join(dir, "App.exe");
    writeFileSync(exe, fakeExe([DISABLE, DISABLE, DISABLE, ENABLE, ENABLE, ENABLE, DISABLE, ENABLE, ENABLE]));
    expect(await checkFuses(exe)).toEqual(["EnableNodeCliInspectArguments is enabled, expected disabled"]);
  });

  it("does not take a file without a fuse wire for a configured one", async () => {
    const exe = join(dir, "App.exe");
    writeFileSync(exe, Buffer.from("not an electron executable"));
    const problems = await checkFuses(exe);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("the fuses cannot be read");
  });
});

describe("checkAsar", () => {
  function pack(opts: { exeHash?: string; looseApp?: boolean; noAsar?: boolean }): { appDir: string; exe: string; hash: string } {
    const appDir = join(dir, "app");
    mkdirSync(join(appDir, "resources"), { recursive: true });
    const asar = fakeAsar();
    if (!opts.noAsar) writeFileSync(join(appDir, "resources", "app.asar"), asar.file);
    if (opts.looseApp) mkdirSync(join(appDir, "resources", "app"));
    const exe = join(appDir, "App.exe");
    writeFileSync(exe, Buffer.concat([fakeExe(), integrityEntry(opts.exeHash ?? asar.hash)]));
    return { appDir, exe, hash: asar.hash };
  }

  it("hashes the JSON header of the archive", () => {
    const { appDir, hash } = pack({});
    expect(asarHeaderHash(join(appDir, "resources", "app.asar"))).toBe(hash);
  });

  it("accepts an asar whose header hash is embedded in the exe", () => {
    const { appDir, exe } = pack({});
    expect(checkAsar(appDir, exe)).toEqual([]);
  });

  it("rejects a program without app.asar", () => {
    const { appDir, exe } = pack({ noAsar: true });
    expect(checkAsar(appDir, exe)[0]).toContain("is missing");
  });

  it("rejects an exe that carries the hash of another asar", () => {
    const { appDir, exe } = pack({ exeHash: "0".repeat(64) });
    const problems = checkAsar(appDir, exe);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("no integrity entry");
  });

  it("rejects a loose app folder next to the archive", () => {
    const { appDir, exe } = pack({ looseApp: true });
    expect(checkAsar(appDir, exe)).toEqual(["a loose resources\\app folder exists next to app.asar"]);
  });

  it("finds the one exe of an application folder", () => {
    const { appDir, exe } = pack({});
    expect(findMainExe(appDir)).toBe(exe);
    writeFileSync(join(appDir, "Other.exe"), "x");
    expect(() => findMainExe(appDir)).toThrow(/exactly one .exe/);
  });
});

describe("the command line", () => {
  function run(...args: string[]) {
    return spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
  }

  it("apply sets the fuses of a folder, check then passes, and a changed asar fails the check", () => {
    const appDir = join(dir, "app");
    mkdirSync(join(appDir, "resources"), { recursive: true });
    const asar = fakeAsar();
    writeFileSync(join(appDir, "resources", "app.asar"), asar.file);
    writeFileSync(join(appDir, "App.exe"), Buffer.concat([fakeExe(), integrityEntry(asar.hash)]));

    const before = run("check", appDir);
    expect(before.status).toBe(1);
    expect(before.stderr).toContain("RunAsNode is enabled, expected disabled");

    const applied = run("apply", appDir);
    expect(applied.stderr).toBe("");
    expect(applied.status).toBe(0);
    expect(applied.stdout).toContain("RunAsNode=disabled");
    expect(run("check", join(appDir, "App.exe")).status).toBe(0);
    expect(run("check", appDir).status).toBe(0);

    writeFileSync(join(appDir, "resources", "app.asar"), fakeAsar('{"files":{"evil.js":{"size":9,"offset":"0"}}}').file);
    const tampered = run("check", appDir);
    expect(tampered.status).toBe(1);
    expect(tampered.stderr).toContain("no integrity entry");
  });

  it("refuses an unknown command", () => {
    expect(run("flip", dir).status).toBe(2);
  });
});

describe("the installer build", () => {
  const script = readFileSync(join(import.meta.dirname, "..", "..", "..", "scripts", "build-installer.ps1"), "utf8");

  it("sets the fuses after packaging and reads them back from the package it made", () => {
    const apply = script.indexOf("'apply' $pkgDir");
    const pack = script.indexOf("'pack', '--packId'");
    const check = script.indexOf("'check' $probe");
    expect(apply).toBeGreaterThan(0);
    expect(pack).toBeGreaterThan(apply);
    expect(check).toBeGreaterThan(pack);
  });

  it("never touches the Electron of node_modules, which the dev start and the end-to-end tests launch", () => {
    expect(script).not.toMatch(/node_modules\\electron\\dist/);
    expect(script).not.toMatch(/electron-fuses\.ts'?\s+'?(apply|check)'?\s+\$root/);
  });
});
