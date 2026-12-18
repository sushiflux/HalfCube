// The clips inside the text of the HTML manual (scripts/docs-html/clip-figures.mjs): the markers in both Markdown files, the figures made of them,
// and the PDF, which has to ignore them.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without type declarations
import * as figureModule from "../../../scripts/docs-html/clip-figures.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as buildModule from "../../../scripts/docs-html/build.mjs";
// @ts-expect-error plain ESM script without type declarations
import * as renderModule from "../../../scripts/docs-pdf/render.mjs";

interface Marker {
  id: string;
  line: number;
  chapter: number;
}
const figures = figureModule as unknown as {
  SKETCH_CLIPS: string[];
  BODY_CLIPS: string[];
  CLIP_TITLES: Record<string, { de: string; en: string }>;
  findClipMarkers: (markdown: string) => Marker[];
  applyClips: (html: string, options: { lang: string; available: Map<string, object> }) => { html: string; used: string[] };
  clipFigure: (options: { id: string; lang: string; entry?: object }) => string;
};
const build = buildModule as unknown as {
  MANUALS: { lang: string; source: string }[];
  renderManual: (options: Record<string, unknown>) => { html: string; clips: string[] };
};
const render = renderModule as unknown as {
  renderBody: (body: string, options: Record<string, unknown>) => { html: string };
};

const manuals = build.MANUALS.map((m) => {
  const folder = join(dirname(m.source), "clips");
  const files = existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith(".webm")).map((f) => f.slice(0, -5)).sort() : [];
  const text = readFileSync(m.source, "utf8");
  return { ...m, text, files, markers: figures.findClipMarkers(text) };
});
const [de, en] = manuals;
if (!de || !en) throw new Error("the manuals are not both there");

describe("clip markers in the Markdown", () => {
  it("both languages have the same markers in the same order, under the same section numbers", () => {
    expect(en.markers.map((m) => m.id)).toEqual(de.markers.map((m) => m.id));
    expect(en.markers.map((m) => m.chapter)).toEqual(de.markers.map((m) => m.chapter));
  });

  for (const manual of manuals) {
    it(`${manual.lang}: every clip file is used, each by exactly one marker, and every marker has its file`, () => {
      const ids = manual.markers.map((m) => m.id);
      expect([...ids].sort()).toEqual(manual.files);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it(`${manual.lang}: sketch sections show the sketch clips, chapter 9 the body clips (fillet and mirror exist for both)`, () => {
      const wrong = manual.markers.filter((m) => (m.chapter === 9 ? !figures.BODY_CLIPS.includes(m.id) : !figures.SKETCH_CLIPS.includes(m.id)));
      expect(wrong).toEqual([]);
      const ids = manual.markers.map((m) => m.id);
      for (const id of ["sketch-fillet", "sketch-mirror", "fillet", "mirror"]) expect(ids).toContain(id);
    });

    it(`${manual.lang}: the arcs by centre and by tangent have no clip, only the arc through three points`, () => {
      expect(manual.files).toContain("arc3p");
      expect(manual.files.filter((f) => /arcCenter|arcTangent/.test(f))).toEqual([]);
      expect(manual.markers.filter((m) => /arcCenter|arcTangent/.test(m.id))).toEqual([]);
    });
  }

  it("the two groups together are the clip files, and every clip has a name for the caption in both languages", () => {
    expect([...figures.SKETCH_CLIPS, ...figures.BODY_CLIPS].sort()).toEqual(de.files);
    for (const id of de.files) expect(figures.CLIP_TITLES[id]).toMatchObject({ de: expect.any(String), en: expect.any(String) });
  });

  it("a marker has to stand alone on its line; markers in code blocks are no markers", () => {
    expect(() => figures.findClipMarkers("# 1 A\n\nText <!--clip:line--> more\n")).toThrow(/allein/);
    expect(() => figures.findClipMarkers("# 1 A\n\n<!-- clip:line -->\n")).toThrow(/allein/);
    expect(figures.findClipMarkers("# 2 A\n\n```\n<!--clip:line-->\n```\n\n## 2.1 B\n\n<!--clip:circle-->\n")).toEqual([{ id: "circle", line: 9, chapter: 2 }]);
  });
});

describe("figures in the HTML", () => {
  const sample = "# 4 Skizzen\n\n## 4.6 Linie\n\n<!--clip:line-->\n\nText.\n";

  it("a marker without its file stops the build", () => {
    const run = (exists: (path: string) => boolean) =>
      build.renderManual({ markdown: sample, sourceDir: join("C:", "manual"), lang: "de", version: "v1", brandName: "X", credit: "Mit ♥ gemacht", exists, readImage: () => Buffer.alloc(0), readText: () => "{}" });
    expect(() => run(() => false)).toThrow(/<!--clip:line--> ohne Datei/);
    expect(run(() => true).clips).toEqual(["line"]);
  });

  it("the figure: muted, looping, inline, no autoplay, loads nothing before the script says so, 16:9 with the size given, a label and a caption in the language", () => {
    for (const lang of ["de", "en"]) {
      const html = figures.clipFigure({ id: "line", lang, entry: { width: 640, height: 360 } });
      expect(html).toContain('src="clips/line.webm"');
      expect(html).toMatch(/<video[^>]*\bmuted\b[^>]*\bloop\b[^>]*\bplaysinline\b[^>]*preload="none"/);
      expect(html).not.toMatch(/autoplay/);
      expect(html).toContain('width="640" height="360"');
      expect(html).toContain("aria-label=");
      expect(html).toContain(lang === "de" ? "Kurzer Clip:" : "Short clip:");
      expect(html).not.toMatch(/\sstyle=|\sonclick=|<script/);
    }
  });

  for (const manual of manuals) {
    it(`${manual.lang}: the whole manual has one figure per marker, every video from clips/, no inline script or style`, () => {
      const { html, clips } = build.renderManual({
        markdown: manual.text,
        sourceDir: dirname(manual.source),
        lang: manual.lang,
        version: "v1",
        brandName: "HalfCube",
        credit: "Mit ♥ gemacht",
        exists: () => true,
        readImage: () => Buffer.alloc(0),
      });
      expect(clips).toEqual(manual.markers.map((m) => m.id));
      expect(html.match(/<figure class="clip"/g)?.length).toBe(manual.markers.length);
      expect(html.match(/<video[^>]*\ssrc="clips\/[A-Za-z0-9-]+\.webm"/g)?.length).toBe(manual.markers.length);
      expect(html).not.toContain("<!--clip:");
      expect(html).not.toMatch(/\sstyle="|<script(?![^>]*\ssrc=)/);
    });
  }
});

describe("the PDF ignores the markers", () => {
  it("the PDF's HTML is the same with and without them (only an HTML comment is left)", () => {
    const stub = { embed: () => ({ src: "x.png", style: "" }) };
    for (const manual of manuals) {
      const without = manual.text.replace(/^<!--clip:[A-Za-z0-9-]+-->\n\n/gm, "");
      expect(without).not.toContain("<!--clip:");
      const withMarkers = render.renderBody(manual.text.replace(/^---\n[\s\S]*?\n---\n/, ""), { sourceDir: dirname(manual.source), en: manual.lang === "en", ...stub }).html;
      const plain = render.renderBody(without.replace(/^---\n[\s\S]*?\n---\n/, ""), { sourceDir: dirname(manual.source), en: manual.lang === "en", ...stub }).html;
      expect(withMarkers.replace(/<!--clip:[A-Za-z0-9-]+-->\n?/g, "")).toBe(plain);
      expect(withMarkers).not.toContain("<video");
    }
  });
});
