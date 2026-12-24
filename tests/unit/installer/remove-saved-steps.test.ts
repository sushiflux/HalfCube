// The uninstall hook removes the saved steps and the memory of linked files (installer/app/remove-saved-steps.cjs): only the program's own files, nothing through a link.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

type Remove = (this: void, input: { env: Record<string, string | undefined>; productName: string }) => number;
const { removeSavedSteps, removeLinkedFiles } = createRequire(import.meta.url)("../../../installer/app/remove-saved-steps.cjs") as {
  removeSavedSteps: Remove;
  removeLinkedFiles: Remove;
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

  it("does not go through a junction in place of the session folder", () => {
    const elsewhere = join(root, "elsewhere");
    mkdirSync(join(elsewhere, "saved-steps"), { recursive: true });
    writeFileSync(join(elsewhere, "saved-steps", "key"), "x");
    mkdirSync(join(root, "HalfCube"));
    symlinkSync(elsewhere, join(root, "HalfCube", "session"), "junction");
    expect(run()).toBe(0);
    expect(existsSync(join(elsewhere, "saved-steps", "key"))).toBe(true);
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

describe("removeLinkedFiles", () => {
  const OWN = ["linked-files.json", "~linked-files.json.0a1b2c3d.tmp"];
  const runLinked = () => removeLinkedFiles({ env: { LOCALAPPDATA: root }, productName: "HalfCube" });
  const sessionDir = () => join(root, "HalfCube", "session");

  it("removes the memory and its leftover, and keeps the folder and everything else", () => {
    const other = ["Preferences", "linked-files.json.bak", "my-linked-files.json", "~linked-files.json.0a1b.tmp"];
    mkdirSync(join(sessionDir(), "GPUCache"), { recursive: true });
    writeFileSync(join(sessionDir(), "GPUCache", "linked-files.json"), "x");
    for (const name of [...OWN, ...other]) writeFileSync(join(sessionDir(), name), "x");
    expect(runLinked()).toBe(OWN.length);
    expect(readdirSync(sessionDir()).sort()).toEqual(["GPUCache", ...other].sort());
    expect(existsSync(join(sessionDir(), "GPUCache", "linked-files.json"))).toBe(true);
  });

  it("leaves a folder of that name", () => {
    mkdirSync(join(sessionDir(), "linked-files.json"), { recursive: true });
    expect(runLinked()).toBe(0);
    expect(existsSync(join(sessionDir(), "linked-files.json"))).toBe(true);
  });

  it("does not go through a junction", () => {
    const elsewhere = join(root, "elsewhere");
    mkdirSync(elsewhere);
    writeFileSync(join(elsewhere, "linked-files.json"), "x");
    mkdirSync(join(root, "HalfCube"));
    symlinkSync(elsewhere, sessionDir(), "junction");
    expect(runLinked()).toBe(0);
    expect(existsSync(join(elsewhere, "linked-files.json"))).toBe(true);
  });

  it("does nothing without the folder or without the variable", () => {
    expect(runLinked()).toBe(0);
    expect(removeLinkedFiles({ env: {}, productName: "HalfCube" })).toBe(0);
  });

  it("is called by the uninstall hook", () => {
    expect(readFileSync(new URL("../../../installer/app/entry.cjs", import.meta.url), "utf8")).toContain("removeLinkedFiles(data)");
  });
});
