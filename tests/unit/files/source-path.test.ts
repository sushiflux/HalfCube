// Where the file of a linked part may be, and what may be written about it (desktop/src/files/source-path.ts): every way out of the folder, and that nobody's name gets into a project.
import { win32 } from "node:path";
import { describe, expect, it } from "vitest";
import { folderFault } from "../../../app/src/document/links.ts";
import { folderFor, isSourceName, liesIn, nearPlace, pathOf, placeOf } from "../../../desktop/src/files/source-path.ts";
import { ANNA, win } from "./source-helpers.ts";

const project = win("C:\\Work\\Regal\\Regal.hcube");
const near = (file: string, folder?: string, from = project): string | null => {
  const place = nearPlace(from, { file, ...(folder !== undefined ? { folder } : {}) });
  return place && pathOf(place);
};

describe("a full path is taken apart by its characters", () => {
  it("takes a drive or a share and plain names", () => {
    expect(placeOf("c:\\Work\\a.hcube", "win32")).toMatchObject({ root: "C:\\", letter: "C", share: false, names: ["Work", "a.hcube"] });
    expect(placeOf("\\\\nas\\cad\\Teile\\a.hcube", "win32")).toMatchObject({ root: "\\\\nas\\cad\\", letter: null, share: true, names: ["Teile", "a.hcube"] });
    expect(placeOf("/home/anna/a.hcube", "posix")).toMatchObject({ root: "/", names: ["home", "anna", "a.hcube"] });
  });

  it.each(["C:a.hcube", "\\a.hcube", "a.hcube", "..\\a.hcube", "\\\\?\\C:\\a.hcube", "\\\\.\\C:\\a.hcube", "\\\\?\\UNC\\nas\\cad\\a.hcube", "//?/C:/a.hcube", "\\\\nas", "\\\\nas\\cad", "C:\\a\\..\\b.hcube", "C:\\a\\\\b.hcube", "C:\\a.hcube:s", "C:\\", "C:\\a\u0000.hcube", ""])("refuses %j", (path) => {
    expect(placeOf(path, "win32")).toBeNull();
  });
});

describe("the place a project names", () => {
  it("lies next to the project, below it, or at most two folders up and then down", () => {
    expect(near("Bein.hcube")).toBe("C:\\Work\\Regal\\Bein.hcube");
    expect(near("Bein.hcube", "Teile/Holz")).toBe("C:\\Work\\Regal\\Teile\\Holz\\Bein.hcube");
    expect(near("Bein.hcube", "../Teile")).toBe("C:\\Work\\Teile\\Bein.hcube");
    expect(near("Bein.hcube", "../..")).toBe("C:\\Bein.hcube");
    expect(near("Bein.hcube", "../Teile", win("\\\\nas\\cad\\Regal\\Regal.hcube"))).toBe("\\\\nas\\cad\\Teile\\Bein.hcube");
  });

  it.each(["../../..", "../../../Windows", "Teile/../..", "a/../../../b", "..\\..\\..", "./a", ".", "a//b", "/a", "a/", ""])("does not leave the surroundings: folder %j", (folder) => {
    expect(near("Bein.hcube", folder)).toBeNull();
  });

  it("does not stop at the root when more steps up are asked for than there are", () => {
    const high = win("C:\\Regal\\Regal.hcube");
    // path.resolve would quietly stay at C:\.
    expect(near("Bein.hcube", "../..", high)).toBeNull();
    expect(near("Bein.hcube", "..", high)).toBe("C:\\Bein.hcube");
    expect(near("Bein.hcube", "..", win("C:\\Regal.hcube"))).toBeNull();
  });

  it.each(["C:", "C:Teile", "D:\\", "\\Teile", "//server/x", "\\\\server\\x", "\\\\?\\C:", "\\\\.\\C:", "?", "C:/Windows"])("takes no drive, no server and no device path: %j", (text) => {
    expect(near("Bein.hcube", text)).toBeNull();
    expect(near(`${text}\\Bein.hcube`)).toBeNull();
    expect(near(`${text}/Bein.hcube`)).toBeNull();
    expect(near(`${text}Bein.hcube`)).toBeNull();
  });

  it.each(["NUL.hcube", "nul.hcube", "CON.hcube", "COM1.hcube", "COM\u00b9.hcube", "LPT\u00b2.x.hcube", "CONIN$", "CONOUT$.hcube", "a.hcube:s", "a.hcube::$DATA", "a.hcube.", "a.hcube ", "a\u202eebuch.hcube", "a\u0000.hcube", "a*.hcube", "a", "a.exe", "a.hcube.exe", ".."])("takes no device, stream, hidden sign or other kind of file: %j", (file) => {
    expect(near(file)).toBeNull();
    expect(isSourceName(file)).toBe(false);
  });

  it.each(["NUL", "aux.x", "COM\u00b2", "CONIN$", "a:s", "a.", "a ", "a\u202e", "a|b"])("checks every folder of the way the same: %j", (name) => {
    for (const folder of [name, `Teile/${name}`, `../${name}`, `${name}/Teile`]) expect(near("Bein.hcube", folder)).toBeNull();
  });

  it("takes the extension in any case", () => {
    expect(near("Bein.HCUBE")).toBe("C:\\Work\\Regal\\Bein.HCUBE");
  });
});

describe("what a project may say about the folder", () => {
  const folder = (from: string, to: string, privacy = ANNA) => folderFor(win(from), win(to), privacy);

  it("writes the way from the project, with /", () => {
    expect(folder("C:\\Work\\Regal\\R.hcube", "C:\\Work\\Teile\\B.hcube")).toEqual({ kind: "folder", folder: "../Teile" });
    expect(folder("C:\\Work\\R.hcube", "C:\\Work\\Teile\\Holz\\B.hcube")).toEqual({ kind: "folder", folder: "Teile/Holz" });
    expect(folder("C:\\Work\\a\\b\\R.hcube", "C:\\work\\B.hcube")).toEqual({ kind: "folder", folder: "../.." });
    expect(folder("C:\\Users\\anna\\Documents\\Regal\\R.hcube", "C:\\Users\\anna\\Documents\\Teile\\B.hcube")).toEqual({ kind: "folder", folder: "../Teile" });
    expect(folder("\\\\nas\\cad\\Holz\\Regal\\R.hcube", "\\\\nas\\cad\\Holz\\Teile\\B.hcube")).toEqual({ kind: "folder", folder: "../Teile" });
  });

  it("says nothing for the same folder", () => {
    expect(folder("C:\\Work\\R.hcube", "c:\\WORK\\B.hcube")).toEqual({ kind: "same" });
    expect(folder("C:\\Users\\anna\\R.hcube", "C:\\Users\\anna\\B.hcube")).toEqual({ kind: "same" });
  });

  it.each([
    ["another drive", "C:\\Work\\R.hcube", "D:\\Work\\B.hcube", "elsewhere"],
    ["a share", "C:\\Work\\R.hcube", "\\\\nas\\cad\\B.hcube", "elsewhere"],
    ["another share", "\\\\nas\\alt\\x\\R.hcube", "\\\\nas\\cad\\x\\B.hcube", "elsewhere"],
    ["only the drive in common", "C:\\Work\\R.hcube", "C:\\Teile\\B.hcube", "elsewhere"],
    ["only the share in common", "\\\\nas\\cad\\Regal\\R.hcube", "\\\\nas\\cad\\Teile\\B.hcube", "elsewhere"],
    ["the user's own folder in common", "C:\\Users\\anna\\Documents\\R.hcube", "C:\\Users\\anna\\Desktop\\B.hcube", "private"],
    ["the folder of all users in common", "C:\\Users\\anna\\R.hcube", "C:\\Users\\Public\\B.hcube", "private"],
    ["more than two folders up", "C:\\Work\\a\\b\\c\\R.hcube", "C:\\Work\\B.hcube", "tooFar"],
    ["the user in a name", "C:\\Work\\R.hcube", "C:\\Work\\Anna\\B.hcube", "private"],
    ["the user inside a name", "C:\\Work\\R.hcube", "C:\\Work\\Teile von ANNA 2\\B.hcube", "private"],
    ["the computer in a name", "C:\\Work\\R.hcube", "C:\\Work\\Sicherung\\pc-anna\\B.hcube", "private"],
    ["a short form that can hide a name", "C:\\Work\\R.hcube", "C:\\Work\\ANNAMU~1\\B.hcube", "private"],
  ])("writes only the name of the file: %s", (_what, from, to, why) => {
    expect(folder(from, to)).toEqual({ kind: "nameOnly", why });
  });

  it("knows the user's folder by its own name too, and a name of two letters only as a word", () => {
    const jo = { user: "jo", host: "", home: "C:\\Users\\johanna.mueller" };
    expect(folder("C:\\Work\\R.hcube", "C:\\Work\\Johanna.Mueller\\B.hcube", jo)).toMatchObject({ why: "private" });
    expect(folder("C:\\Work\\R.hcube", "C:\\Work\\Teile_Jo\\B.hcube", jo)).toMatchObject({ why: "private" });
    expect(folder("C:\\Work\\R.hcube", "C:\\Work\\Teile-Jo\\B.hcube", jo)).toMatchObject({ why: "private" });
    expect(folder("C:\\Work\\R.hcube", "C:\\Work\\Joche\\B.hcube", jo)).toEqual({ kind: "folder", folder: "Joche" });
    expect(folder("C:\\Work\\R.hcube", "C:\\Work\\Teile\\B.hcube", { user: "", host: "", home: null })).toEqual({ kind: "folder", folder: "Teile" });
  });
});

it("finds what lies in a folder, not what only starts with its name", () => {
  const cloud = win("C:\\Users\\anna\\OneDrive");
  expect(liesIn(win("C:\\users\\ANNA\\onedrive\\a\\b.hcube"), cloud)).toBe(true);
  expect(liesIn(win("C:\\Users\\anna\\OneDrive alt\\b.hcube"), cloud)).toBe(false);
  expect(liesIn(win("D:\\Users\\anna\\OneDrive\\b.hcube"), cloud)).toBe(false);
});

describe("made-up paths", () => {
  // A fixed start, so a failure comes again (mulberry32).
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  it("whatever a project says, the place is in its surroundings, and Windows' own rules lead to the same one", () => {
    const next = random(20261223);
    const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
    const pieces = ["..", "..", ".", "", "a", "Teile", "Bein", "/", "/", "/", "\\", ":", "C:", "NUL", "COM\u00b9", "CONIN$", "?", "\\\\?\\", "//server/x", " ", ".", "~1", "%TEMP%", "\u202e", "\u0000", "\ud800", "$DATA", "\u00e4", "a\u0308"];
    const text = (most: number): string => Array.from({ length: Math.floor(next() * most) }, () => pick(pieces)).join("");
    const plain = (): string => Array.from({ length: 1 + Math.floor(next() * 4) }, () => pick(["..", "a", "Teile", "b c", "\u00e4"])).join("/");
    let accepted = 0;
    for (let i = 0; i < 200_000; i++) {
      const depth = Math.floor(next() * 4);
      const from = win(`${pick(["C:\\", "\\\\nas\\cad\\"])}${Array.from({ length: depth }, () => `${pick(["x", "y", "Teile"])}\\`).join("")}R.hcube`);
      const folder = next() < 0.5 ? plain() : text(7);
      const file = next() < 0.6 ? "Bein.hcube" : `${text(5)}.hcube`;
      const place = nearPlace(from, { file, folder });
      if (place === null) continue;
      accepted++;
      const path = pathOf(place);
      const base = win32.dirname(pathOf(from));
      // Below the folder two steps up, on the same drive, and just where Windows would go with this text.
      expect(path.startsWith(from.root)).toBe(true);
      expect(win32.resolve(base, folder, file)).toBe(path);
      expect(win32.relative(base, path).split("\\").filter((s) => s === "..").length).toBeLessThanOrEqual(2);
      expect(placeOf(path, "win32")).toEqual(place);
      expect([":", "*", "?", '"', "<", ">", "|", "\u0000"].some((c) => path.slice(from.root.length).includes(c))).toBe(false);
      // The way back says the same, or less.
      const back = folderFor(from, place, ANNA);
      expect(back.kind !== "folder" || pathOf(nearPlace(from, { file, folder: back.folder })!) === path).toBe(true);
    }
    expect(accepted).toBeGreaterThan(20_000);
  }, 30_000);

  it("no name of the user or the computer ever gets into a folder that is written, and every written folder leads back", () => {
    const next = random(7);
    const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
    const cased = (s: string): string => Array.from(s, (c) => (next() < 0.5 ? c.toUpperCase() : c)).join("");
    const names = ["Users", "anna", "PC-ANNA", "Teile", "Work", "Teile anna", "anna_alt", "xPC-ANNAx", "ANNA~1", "Kunde", "Holz", "Regal", "a", "b", "Holz", "Regal", "a", "b"];
    const path = (last: string): string => `${pick(["C:\\", "C:\\", "D:\\", "C:\\Users\\anna\\", "\\\\nas\\cad\\"])}${Array.from({ length: Math.floor(next() * 5) }, () => `${cased(pick(names))}\\`).join("")}${last}`;
    let written = 0;
    for (let i = 0; i < 100_000; i++) {
      const from = win(path("R.hcube"));
      // Mostly near each other, else hardly any pair has a folder in common.
      const shared = pathOf(from, Math.floor(next() * from.names.length));
      const down = Array.from({ length: Math.floor(next() * 3) }, () => `${cased(pick(names))}\\`).join("");
      const to = next() < 0.2 ? win(path("B.hcube")) : win(`${shared}${shared.endsWith("\\") ? "" : "\\"}${down}B.hcube`);
      const text = folderFor(from, to, ANNA);
      if (text.kind !== "folder") continue;
      written++;
      expect(text.folder).not.toMatch(/anna/i);
      expect(folderFault(text.folder)).toBeNull();
      expect(pathOf(nearPlace(from, { file: "B.hcube", folder: text.folder })!).toLowerCase()).toBe(pathOf(to).toLowerCase());
    }
    expect(written).toBeGreaterThan(2000);
  });
});
