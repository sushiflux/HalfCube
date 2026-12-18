// The cross references of the HTML manual (scripts/docs-html/cross-refs.mjs): "Abschnitt 7.12", "sections 7.3 and 7.4", "Kapitel 9" become links to the section,
// never inside code, headings, existing links or a quotation; a reference to a missing section is an error; the PDF is made without the step.
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without type declarations
import * as crossModule from "../../../scripts/docs-html/cross-refs.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as buildModule from "../../../scripts/docs-html/build.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as anchorModule from "../../../scripts/docs-html/anchors.mjs";

const link = crossModule as unknown as { linkCrossReferences: (html: string, options: { ids: ReadonlySet<string>; lang: string }) => { html: string; count: number } };
const build = buildModule as unknown as { MANUALS: { lang: string; source: string }[]; renderManual: (options: Record<string, unknown>) => { html: string } };
const anchors = anchorModule as unknown as { collectAnchors: (markdown: string) => { id: string }[] };

const ids = new Set(["s-3", "s-7", "s-9", "s-7-3", "s-7-4", "s-7-12", "s-9-14"]);
const run = (html: string, lang = "de") => link.linkCrossReferences(html, { ids, lang }).html;
const a = (id: string, text: string) => `<a class="xref" href="#${id}">${text}</a>`;

describe("links in the text", () => {
  it("a section and a chapter, German and English", () => {
    expect(run("<p>siehe Abschnitt 7.12.</p>")).toBe(`<p>siehe Abschnitt ${a("s-7-12", "7.12")}.</p>`);
    expect(run("<p>siehe Kapitel 9</p>")).toBe(`<p>siehe Kapitel ${a("s-9", "9")}</p>`);
    expect(run("<p>see section 7.12 and Chapter 3</p>", "en")).toBe(`<p>see section ${a("s-7-12", "7.12")} and Chapter ${a("s-3", "3")}</p>`);
  });

  it("a list of sections links every number", () => {
    expect(run("<p>Abschnitte 7.3 und 7.4</p>")).toBe(`<p>Abschnitte ${a("s-7-3", "7.3")} und ${a("s-7-4", "7.4")}</p>`);
    expect(run("<p>sections 7.3, 7.4 and 9.14</p>", "en")).toBe(`<p>sections ${a("s-7-3", "7.3")}, ${a("s-7-4", "7.4")} and ${a("s-9-14", "9.14")}</p>`);
    expect(run("<p>Kapitel 3 bis 9</p>")).toBe(`<p>Kapitel ${a("s-3", "3")} bis ${a("s-9", "9")}</p>`);
  });

  it("leaves code, headings, links, attributes and quotations alone", () => {
    for (const same of ["<code>Abschnitt 7.12</code>", "<pre><code>Kapitel 9</code></pre>", "<h2 id=\"x\">Abschnitt 7.12</h2>", '<a href="#s-9">Kapitel 9</a>', '<img alt="Abschnitt 7.12" src="x.png">', "<!--Abschnitt 7.12-->"]) {
      expect(run(same)).toBe(same);
    }
    expect(run("<p>Die Meldung „Abschnitt 7.12 fehlt“ erscheint.</p>")).toBe("<p>Die Meldung „Abschnitt 7.12 fehlt“ erscheint.</p>");
    expect(run("<p>The bar says “Section 3 added”, see section 9.</p>", "en")).toBe(`<p>The bar says “Section 3 added”, see section ${a("s-9", "9")}.</p>`);
  });

  it("text without a number is not a reference", () => {
    expect(run("<p>im Abschnitt Einzeln einstellen, Kapitel für Kapitel</p>")).toBe("<p>im Abschnitt Einzeln einstellen, Kapitel für Kapitel</p>");
  });

  it("a section that does not exist stops the build", () => {
    expect(() => run("<p>Abschnitt 7.99</p>")).toThrow(/7\.99/);
  });
});

describe("the manuals", () => {
  for (const { lang, source } of build.MANUALS) {
    it(`every reference of the ${lang} manual points at a section that exists, and all become links`, () => {
      const markdown = readFileSync(source, "utf8");
      const { html } = build.renderManual({ markdown, sourceDir: dirname(source), lang, version: "v0.0.0.0.0", brandName: "HalfCube", credit: "", exists: () => true, readImage: () => Buffer.alloc(0), readText: () => "{}" });
      const known = new Set(anchors.collectAnchors(markdown).map((x) => x.id));
      const targets = [...html.matchAll(/<a class="xref" href="#([^"]+)">/g)].map((m) => m[1]!);
      expect(targets.length).toBeGreaterThan(100);
      expect(targets.filter((id) => !known.has(id))).toEqual([]);
    });
  }
});
