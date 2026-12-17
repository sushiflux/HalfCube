// The uninstall hook removes the saved steps (installer/app/remove-saved-steps.cjs): only the store's own files, nothing through a link.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const { removeSavedSteps } = createRequire(import.meta.url)("../../../installer/app/remove-saved-steps.cjs") as {
  removeSavedSteps(this: void, input: { env: Record<string, string | undefined>; productName: string }): number;
};

const HEX = "0123456789abcdef0123456789abcdef01234567";
const NAMES = ["key", `${HEX}.steps`, `${HEX}.steps.0123456789ab.tmp`, `${HEX}.steps.0123456789ab.open`];
let root: string;
let folder: string;
const run = () => removeSavedSteps({ env: { LOCALAPPDATA: root }, productName: "HalfCube" });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "hc-uninstall-"));
  folder = join(root, "HalfCube", "session", "saved-steps");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("removeSavedSteps", () => {
  it("removes the store's files and the folder, and leaves the session folder", () => {
    mkdirSync(folder, { recursive: true });
    for (const name of NAMES) writeFileSync(join(folder, name), "x");
    expect(run()).toBe(NAMES.length);
    expect(existsSync(folder)).toBe(false);
    expect(existsSync(join(root, "HalfCube", "session"))).toBe(true);
  });

  it("keeps everything the store did not write", () => {
    mkdirSync(join(folder, `${HEX}.steps`), { recursive: true });
    writeFileSync(join(folder, "key"), "x");
    writeFileSync(join(folder, "notes.txt"), "x");
    expect(run()).toBe(1);
    expect(readdirSync(folder).sort()).toEqual([`${HEX}.steps`, "notes.txt"]);
  });

  it("does not go through a junction", () => {
    const elsewhere = join(root, "elsewhere");
    mkdirSync(elsewhere);
    writeFileSync(join(elsewhere, "key"), "x");
    mkdirSync(join(root, "HalfCube", "session"), { recursive: true });
    symlinkSync(elsewhere, folder, "junction");
    expect(run()).toBe(0);
    expect(existsSync(join(elsewhere, "key"))).toBe(true);
    expect(existsSync(folder)).toBe(true);
  });

  it("does nothing without the folder or without the variable", () => {
    expect(run()).toBe(0);
    expect(removeSavedSteps({ env: {}, productName: "HalfCube" })).toBe(0);
  });

  it("is called by the uninstall hook and packed with the program", () => {
    const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
    expect(read("installer/app/entry.cjs")).toMatch(/onBeforeUninstallFastCallback\(beforeUninstall\)/);
    expect(read("installer/app/entry.cjs")).toContain('require("./remove-saved-steps.cjs")');
    expect(read("scripts/build-installer.ps1")).toContain("installer\\app\\remove-saved-steps.cjs");
  });
});
