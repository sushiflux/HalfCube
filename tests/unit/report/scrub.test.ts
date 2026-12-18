// What leaves the computer with an error text (app/src/report/scrub.ts): no folder, no file name, no name the user gave, no address, while the code positions and
// the program's own words stay.
import { describe, expect, it } from "vitest";
import { branding } from "../../../app/src/branding.ts";
import { replaceNames, scrubText, type ScrubOptions } from "../../../app/src/report/scrub.ts";

const words = { file: "<Datei>", path: "<Pfad>", name: "<Name>", address: "<Adresse>" };
const scrub = (text: string, options: Partial<ScrubOptions> = {}) => scrubText(text, { words, ...options });

describe("paths", () => {
  it.each([
    ["a drive path with spaces", String.raw`C:\Users\Max Muster\Eigene Teile\Geheim v1.2 neu.hcube konnte nicht gelesen werden`, "<Pfad> konnte nicht gelesen werden"],
    ["a folder without an extension", String.raw`Der Ordner D:\Kunden\Max Muster\Projekt fehlt`, "Der Ordner <Pfad>"],
    ["a folder with a comma in its name", String.raw`C:\Muster, Max\Geheim\x.stl: kein Zugriff`, "<Pfad>: kein Zugriff"],
    ["forward slashes", "C:/Users/Max/Teil.step ist beschädigt.", "<Pfad> ist beschädigt."],
    ["the system's single quotes", String.raw`ENOENT: no such file or directory, open 'C:\Users\Max Muster\a b.hcube'`, "ENOENT: no such file or directory, open '<Pfad>'"],
    ["two paths", String.raw`EPERM: rename 'C:\Users\Max\a' -> 'C:\Users\Max\b'`, "EPERM: rename '<Pfad>' -> '<Pfad>'"],
    ["a share", String.raw`\\NAS-MAX\Teile\Halter.hcube fehlt`, "<Pfad> fehlt"],
    ["the long form", String.raw`\\?\C:\Users\Max\x.hcube fehlt`, "<Pfad> fehlt"],
    ["a file address", "file:///C:/Users/Max%20Muster/x.html fehlt", "<Pfad> fehlt"],
    ["a folder variable", String.raw`%APPDATA%\Max\settings.json fehlt`, "<Pfad> fehlt"],
    ["a Unix path", "open /home/max/teile/halter.stl failed", "open <Pfad> failed"],
    ["the home folder", "open ~/teile/halter.stl failed", "open <Pfad> failed"],
    ["folders without a root", String.raw`Teile\Max Muster\halter.stl fehlt`, "<Pfad> fehlt"],
    ["a folder whose name looks like a sentence", String.raw`Datei C:\Kunden\Dr. Max Muster, Geheimprojekt - Entwurf (alt) fehlt`, "Datei <Pfad>"],
    ["a folder with a number behind a dot", String.raw`Datei C:\Kunden\v1.2 Max Muster fehlt`, "Datei <Pfad>"],
    ["a folder before a colon", String.raw`C:\Kunden\Dr. Max Muster: kein Zugriff`, "<Pfad>: kein Zugriff"],
    ["a share with forward slashes", "//nas/max muster/geheim.stl fehlt", "<Pfad> fehlt"],
    ["typographic quotes", String.raw`„C:\Users\Max\Teil“ fehlt`, "„<Pfad>“ fehlt"],
  ])("removes %s", (_what, raw, expected) => {
    expect(scrub(raw)).toBe(expected);
  });

  it("leaves fractions, dates and ratios alone", () => {
    for (const text of ["und/oder", "12/18/2026 at 10:30:45", "Schritt 3/5", "a / b", "n/a"]) expect(scrub(text)).toBe(text);
  });
});

describe("file names", () => {
  it("removes a name with spaces and dots back to the last sign before it", () => {
    expect(scrub("Gehäuse für Max v2.1 final.hcube konnte nicht geöffnet werden")).toBe("<Datei> konnte nicht geöffnet werden");
    // The word between two names goes with the second one: more is removed than needed, never less.
    expect(scrub("Nicht lesbar: Max Muster.stl, a.obj und b.3mf.")).toBe("Nicht lesbar: <Datei>, <Datei> <Datei>.");
  });

  it("knows the files of other programs", () => {
    for (const name of ["Max Muster.FCStd", "Max.blend", "Max.3dm", "Max.sat", "Max.x_t", "Max.ply", "Max.tiff", "Max.bmp"]) expect(scrub(`${name} fehlt`)).toBe("<Datei> fehlt");
  });

  it("keeps the program's own files and bare extensions", () => {
    const text = `In der Datei fehlt manifest.json, ${branding.slug}-engine.exe fehlt, mit der Endung .hcube.`;
    expect(scrub(text)).toBe(text);
  });
});

describe("names", () => {
  it("removes what stands in quotation marks, except the program's own words", () => {
    expect(scrub("„Halter Max“ kann nicht abgerundet werden")).toBe("„<Name>“ kann nicht abgerundet werden");
    expect(scrub("“Bracket” and \"Holder\" and 'Plate'")).toBe("“<Name>” and \"<Name>\" and '<Name>'");
    expect(scrub("„Extrudieren“ und „Halter“", { isOwnText: (t) => t === "Extrudieren" })).toBe("„Extrudieren“ und „<Name>“");
  });

  it("keeps the property of a program error and an apostrophe", () => {
    const text = "Cannot read properties of undefined (reading 'faces'). It doesn't matter, Max's isn't.";
    expect(scrub(text)).toBe(text);
  });

  it("removes the names of the open document without quotation marks, whole words only", () => {
    expect(scrub("Halter: Kante von Halter fehlt, Halterung bleibt, HALTER 2", { names: ["Halter", "Halter 2", "x"] })).toBe("<Name>: Kante von <Name> fehlt, Halterung bleibt, <Name>");
    expect(scrub("a.b(c) fehlt", { names: ["a.b(c)"] })).toBe("<Name> fehlt");
  });
});

describe("the names of the account and the computer", () => {
  it("are found beside an underscore and however an umlaut is written", () => {
    expect(replaceNames("backup_maxmu_2 DESKTOP-MAXI_c", ["maxmu", "DESKTOP-MAXI"], "<Name>")).toBe("backup_<Name>_2 <Name>_c");
    expect(replaceNames("M\u00FCller, Mu\u0308ller", ["M\u00FCller"], "<Name>")).toBe("<Name>, <Name>");
    expect(replaceNames("M\u00FCller, Mu\u0308ller", ["Mu\u0308ller"], "<Name>")).toBe("<Name>, <Name>");
  });
});

describe("addresses", () => {
  it("shortens web addresses to the host and removes local ones", () => {
    expect(scrub("GET https://user:pw@github.com/a/b?token=1 failed")).toBe("GET https://github.com failed");
    expect(scrub("GET http://nas/teile failed, http://192.168.1.20:80/x")).toBe("GET <Adresse> failed, <Adresse>");
  });

  it("removes e-mail, IP addresses and account ids, but no version numbers and times", () => {
    expect(scrub("max.muster@example.org 10.0.0.7 fe80::1c2d:3e4f S-1-5-21-111-222-333-1001")).toBe("<Adresse> <Adresse> <Adresse> <Name>");
    for (const text of ["Driver 31.0.15.6094", "v2026.12.18.1.41250", "10.0.26100", "12:30:45", "hc::Face"]) expect(scrub(text)).toBe(text);
  });
});

describe("stacks", () => {
  it("keeps function, file and position of a frame without the folder", () => {
    const stack = [
      "TypeError: x is not a function",
      `    at update (app://${branding.slug}/assets/index-1a2b.js:10:2000)`,
      "    at http://127.0.0.1:5313/src/viewport/View.tsx?t=123:5:7",
      String.raw`    at run (C:\Users\Max Muster\app\resources\main.cjs:12:5)`,
      "    at file:///C:/Users/Max%20Muster/app/dist/preload.cjs:1:2",
    ].join("\n");
    expect(scrub(stack)).toBe(
      ["TypeError: x is not a function", "    at update (index-1a2b.js:10:2000)", "    at View.tsx:5:7", "    at run (main.cjs:12:5)", "    at preload.cjs:1:2"].join("\n"),
    );
  });
});

describe("limits", () => {
  it("drops the line that was cut and stays fast on long input", () => {
    const long = `${"x ".repeat(9_000)}\n${"Max Muster ".repeat(5_000)}.hcube`;
    const start = performance.now();
    expect(scrub(long)).not.toContain("Muster");
    expect(scrub(String.raw`C:\ `.repeat(5_000)).length).toBeLessThan(20_001);
    expect(scrub("a".repeat(50_000)).length).toBeLessThanOrEqual(20_000);
    expect(performance.now() - start).toBeLessThan(2_000);
  });

  it("removes hidden and direction characters", () => {
    expect(scrub("a\u202Eb\u0007c\u200Bd\r\ne")).toBe("abcd\ne");
  });
});
