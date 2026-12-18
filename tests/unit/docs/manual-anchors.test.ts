// The stable section ids of the manual (scripts/docs-html/anchors.mjs), the table the program uses (app/src/help/manual-anchors.ts)
// and the HTML build that has to carry exactly these ids.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MANUAL_ANCHORS, manualAnchor } from "../../../app/src/help/manual-anchors.ts";
// @ts-expect-error plain ESM script without type declarations
import * as anchorModule from "../../../scripts/docs-html/anchors.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as buildModule from "../../../scripts/docs-html/build.mjs";

interface Anchor {
  id: string;
  depth: number;
  number: string;
  title: string;
}
const anchors = anchorModule as unknown as {
  ANCHOR_PATTERN: RegExp;
  collectAnchors: (markdown: string) => Anchor[];
  checkTopics: (topics: Record<string, string>, byLang: Record<string, { id: string }[]>) => string[];
  compareNumberedIds: (byLang: Record<string, Anchor[]>) => string[];
};
const build = buildModule as unknown as {
  MANUALS: { lang: string; source: string }[];
  renderManual: (options: {
    markdown: string;
    sourceDir: string;
    lang: string;
    version: string;
    brandName: string;
    credit: string;
    exists: () => boolean;
    readImage: () => Buffer;
  }) => { html: string; anchors: Anchor[]; images: Map<string, string> };
  verifyPage: (html: string, anchors: { id: string }[], lang: string) => void;
};

const real = Object.fromEntries(build.MANUALS.map((m) => [m.lang, { source: m.source, text: readFileSync(m.source, "utf8") }]));
const realAnchors = Object.fromEntries(Object.entries(real).map(([lang, m]) => [lang, anchors.collectAnchors(m.text)]));

describe("help topics of the program", () => {
  it("has entries, all of them well-formed section ids", () => {
    expect(Object.keys(MANUAL_ANCHORS).length).toBeGreaterThanOrEqual(3);
    const malformed = Object.entries(MANUAL_ANCHORS).filter(([, id]) => !anchors.ANCHOR_PATTERN.test(id));
    expect(malformed).toEqual([]);
    expect(manualAnchor("ifFormulas")).toBe("s-7-12");
  });

  it("every id the code refers to exists in the German and the English manual", () => {
    expect(anchors.checkTopics(MANUAL_ANCHORS, realAnchors)).toEqual([]);
  });

  it("both manuals have the same numbered section ids", () => {
    expect(anchors.compareNumberedIds(realAnchors)).toEqual([]);
  });
});

describe("id rule", () => {
  const md = ["# 7 Kapitel", "", "## 7.1 Erster", "", "### Unterpunkt", "", "### Unterpunkt", "", "### 7.1.1 Nummeriert", "", "## 7.2 Zweiter", "", "### Unterpunkt"].join("\n");

  it("numbers give s-7-1, unnumbered sub-headings hang under the section above them", () => {
    expect(anchors.collectAnchors(md).map((a) => a.id)).toEqual(["s-7", "s-7-1", "s-7-1--unterpunkt", "s-7-1--unterpunkt-2", "s-7-1-1", "s-7-2", "s-7-2--unterpunkt"]);
  });

  it("ignores the front matter and keeps number and title apart", () => {
    const found = anchors.collectAnchors(`---\ntitle: "X"\n---\n\n# 3 Fenster\n\n## 3.4 Der Browser\n`);
    expect(found).toEqual([
      { id: "s-3", depth: 1, number: "3", title: "Fenster" },
      { id: "s-3-4", depth: 2, number: "3.4", title: "Der Browser" },
    ]);
  });

  it("refuses a section number that occurs twice", () => {
    expect(() => anchors.collectAnchors("# 1 A\n\n## 1.1 B\n\n## 1.1 C\n")).toThrow(/1\.1/);
  });

  it("the pattern accepts what the rule makes and nothing else", () => {
    for (const ok of ["s-7", "s-7-12", "s-7-12--was-if-tut", "s-7-12--x-2"]) expect(ok).toMatch(anchors.ANCHOR_PATTERN);
    for (const bad of ["7-12", "s-", "s-7.12", "s-7-12--", "S-7", "s-7-12#x", "s-7-12 ", "javascript:alert(1)", "../s-7"]) expect(bad).not.toMatch(anchors.ANCHOR_PATTERN);
  });
});

describe("check of the topic table", () => {
  const byLang = { de: [{ id: "s-1" }, { id: "s-1-1" }], en: [{ id: "s-1" }] };

  it("reports an id that is missing in one language, naming the language", () => {
    expect(anchors.checkTopics({ a: "s-1-1" }, byLang)).toEqual(['Thema "a": s-1-1 fehlt im Handbuch (en).']);
  });

  it("reports an id that is missing everywhere and one that is not an id", () => {
    expect(anchors.checkTopics({ a: "s-9" }, byLang)).toHaveLength(2);
    expect(anchors.checkTopics({ a: "kapitel-1" }, byLang)).toEqual([expect.stringContaining("keine Abschnittskennung")]);
  });

  it("reports numbered ids that exist in one language only", () => {
    const a = (id: string, number: string): Anchor => ({ id, depth: 2, number, title: "" });
    expect(anchors.compareNumberedIds({ de: [a("s-1", "1"), a("s-1-1", "1.1")], en: [a("s-1", "1")] })).toEqual(["s-1-1 gibt es in de, aber nicht in en."]);
  });
});

describe("HTML manual", () => {
  for (const [lang, manual] of Object.entries(real)) {
    it(`${lang}: the page carries every id of the list exactly once and refers to nothing outside its folder`, () => {
      const { html, anchors: list, images } = build.renderManual({
        markdown: manual.text,
        sourceDir: manual.source.replace(/[\\/][^\\/]*$/, ""),
        lang,
        version: "v2026.1.2.3.4",
        brandName: "HalfCube",
        credit: "Mit ♥ gemacht",
        exists: () => true,
        readImage: () => Buffer.alloc(0),
      });
      build.verifyPage(html, list, lang);
      const notOnce = Object.entries(MANUAL_ANCHORS).filter(([, id]) => html.split(`id="${id}"`).length !== 2);
      expect(notOnce).toEqual([]);
      expect(images.size).toBeGreaterThan(100);
      expect([...images.keys()].every((rel) => !rel.startsWith("..") && !rel.includes(":"))).toBe(true);
      expect(html).toContain("Content-Security-Policy");
    });
  }

  it("verifyPage rejects a request to the network and a repeated id", () => {
    const page = (body: string): string => `<html><body>${body}</body></html>`;
    expect(() => build.verifyPage(page('<img src="https://example.org/a.png">'), [], "de")).toThrow(/außen/);
    expect(() => build.verifyPage(page('<link rel="stylesheet" href="//cdn.example.org/a.css">'), [], "de")).toThrow(/außen/);
    expect(() => build.verifyPage(page('<h1 id="s-1">a</h1><h2 id="s-1">b</h2>'), [], "de")).toThrow(/doppelt/);
    expect(() => build.verifyPage(page('<h1 id="s-1">a</h1>'), [{ id: "s-2" }], "de")).toThrow(/s-2/);
    // A link the reader clicks is no request.
    expect(() => build.verifyPage(page('<h1 id="s-1">a</h1><a rel="noopener noreferrer" href="https://example.org">x</a>'), [{ id: "s-1" }], "de")).not.toThrow();
  });
});
