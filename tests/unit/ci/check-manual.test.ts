// The manual check (scripts/docs-pdf/check-manual.mjs): images, language parity, figure numbers, titles, forbidden content, --fix.
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without type declarations
import * as checkModule from "../../../scripts/docs-pdf/check-manual.mjs";

interface Parsed {
  images: { name: string; number: number; href: string; title: string }[];
  headings: { number: string }[];
}
interface Report {
  file: string;
  errors: string[];
}
const check = checkModule as unknown as {
  parseManual: (md: string) => Parsed;
  findReferences: (md: string, word: string) => unknown[];
  checkImagesExist: (md: string, dir: string, exists: (p: string) => boolean) => string[];
  compareLanguages: (a: Parsed, b: Parsed) => string[];
  checkReferences: (md: string, parsed: Parsed, word: string) => string[];
  checkTitles: (parsed: Parsed) => string[];
  fixReferences: (md: string, parsed: Parsed, word: string) => { text: string; changes: string[] };
  checkForbidden: (md: string) => string[];
  checkAll: (docs: { word: string; file: string; text: string }[], exists: () => boolean) => Report[];
};
const { parseManual, findReferences, checkImagesExist, compareLanguages, checkReferences, checkTitles, fixReferences, checkForbidden, checkAll } = check;

const doc = [
  "# 1 Start",
  "",
  "Siehe Abbildung 1<!--abb:a--> und Abbildung 2<!--abb:b-->.",
  "",
  "![Erstes Bild](bilder/a.png)",
  "",
  "## 1.1 Mehr",
  "",
  "Ein Bild ![im Satz](bilder/inline.png) zählt nicht.",
  "",
  "![Zweites Bild](bilder/b.png)",
  "",
].join("\n");

describe("parseManual", () => {
  it("numbers only images alone in their paragraph, in order", () => {
    const parsed = parseManual(doc);
    expect(parsed.images.map((i) => [i.name, i.number])).toEqual([["a", 1], ["b", 2]]);
    expect(parsed.headings.map((h) => h.number)).toEqual(["1", "1.1"]);
  });
  it("ignores images inside code fences", () => {
    const parsed = parseManual("# 1 A\n\n```\n![x](bilder/x.png)\n```\n");
    expect(parsed.images).toEqual([]);
  });
});

describe("(a) images exist", () => {
  it("reports a missing file, also an image inside a sentence", () => {
    const errors = checkImagesExist(doc, "/m", (p: string) => p.endsWith("a.png"));
    expect(errors).toHaveLength(2);
    expect(errors.join("\n")).toContain("bilder/b.png");
    expect(errors.join("\n")).toContain("bilder/inline.png");
  });
  it("accepts when everything exists", () => {
    expect(checkImagesExist(doc, "/m", () => true)).toEqual([]);
  });
});

describe("(b) language parity", () => {
  const de = parseManual(doc);
  it("accepts equal documents", () => {
    expect(compareLanguages(de, parseManual(doc))).toEqual([]);
  });
  it("reports different image order and heading numbers", () => {
    const other = parseManual(doc.replace("a.png", "c.png").replace("## 1.1", "## 1.2"));
    const errors = compareLanguages(de, other);
    expect(errors.some((e) => e.includes("Bild 1"))).toBe(true);
    expect(errors.some((e) => e.includes("Überschrift"))).toBe(true);
  });
  it("reports a different image count", () => {
    expect(compareLanguages(de, parseManual("# 1 Start\n"))[0]).toContain("Bildanzahl");
  });
});

describe("(c) figure references", () => {
  const parsed = parseManual(doc);
  it("accepts correct references", () => {
    expect(checkReferences(doc, parsed, "Abbildung")).toEqual([]);
  });
  it("reports a wrong number, an unknown image and a bare number", () => {
    const bad = doc.replace("Abbildung 1<!--abb:a-->", "Abbildung 5<!--abb:a-->") + "\nSiehe Abbildung 3<!--abb:zzz--> und Abbildung 4.\n";
    const errors = checkReferences(bad, parsed, "Abbildung");
    expect(errors.some((e) => e.includes("muss 1 sein"))).toBe(true);
    expect(errors.some((e) => e.includes("nicht im Dokument") && e.includes("zzz"))).toBe(true);
    expect(errors.some((e) => e.includes("ohne Marke"))).toBe(true);
  });
  it("uses the English word for the English manual", () => {
    expect(findReferences("See Figure 2<!--abb:b--> and Abbildung 1.", "Figure")).toHaveLength(1);
  });
  it("does not count the word inside an image title or code", () => {
    expect(findReferences("![Abbildung 9](bilder/a.png)\n\n`Abbildung 7`\n", "Abbildung")).toEqual([]);
  });
});

describe("(d) titles", () => {
  it("reports a numbered image without a title", () => {
    expect(checkTitles(parseManual("![](bilder/a.png)\n"))).toEqual(["Bild ohne Titel: bilder/a.png"]);
    expect(checkTitles(parseManual("![Titel](bilder/a.png)\n"))).toEqual([]);
  });
});

describe("(e) forbidden content", () => {
  it.each([
    "Siehe intern/Konzept.md",
    "Entscheidung Konzept E83",
    "Das ist so (E12).",
    "Pfad G:\\Ordner\\X",
    "Pfad C:\\Users\\Max\\AppData",
    "Adresse http://localhost:5313",
    "Adresse 127.0.0.1",
    "Port 5314",
  ])("flags %s", (line) => {
    expect(checkForbidden(line).length).toBeGreaterThan(0);
  });
  it("allows the made-up example path and normal text", () => {
    expect(checkForbidden("Ordner C:\\Users\\Name\\AppData\\Local\\HalfCube und das Konzept der Skizze.")).toEqual([]);
  });
});

describe("--fix", () => {
  it("rewrites wrong numbers of marked references and reports them", () => {
    const bad = doc.replace("Abbildung 1<!--abb:a-->", "Abbildung 7<!--abb:a-->").replace("Abbildung 2<!--abb:b-->", "Abbildung 10<!--abb:b-->");
    const { text, changes } = fixReferences(bad, parseManual(bad), "Abbildung");
    expect(text).toBe(doc);
    expect(changes).toHaveLength(2);
    expect(changes[0]).toContain("7 -> 1");
    expect(checkReferences(text, parseManual(text), "Abbildung")).toEqual([]);
  });
  it("leaves bare numbers and correct references alone", () => {
    const text = "# 1 A\n\nAbbildung 4 und Abbildung 1<!--abb:a-->.\n\n![T](bilder/a.png)\n";
    const result = fixReferences(text, parseManual(text), "Abbildung");
    expect(result.text).toBe(text);
    expect(result.changes).toEqual([]);
  });
});

describe("checkAll", () => {
  it("combines the per-file checks and the language comparison", () => {
    const en = doc.replace(/Abbildung/g, "Figure");
    const report = checkAll(
      [
        { word: "Abbildung", file: "/m/de/HANDBUCH.md", text: doc },
        { word: "Figure", file: "/m/en/HANDBOOK.md", text: en },
      ],
      () => true,
    );
    expect(report).toHaveLength(3);
    expect(report.flatMap((r) => r.errors)).toEqual([]);
  });
});
