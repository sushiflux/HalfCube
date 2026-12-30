// The words the program itself writes on a sheet, in every language it has: none is cut off, none is written much smaller than it should be, and the names of the views do
// not run into each other. A text of the user may be shortened, so there is none here.
import { beforeAll, describe, expect, it } from "vitest";
import type { DrawingSheet } from "../../../app/src/document/types.ts";
import { cutList } from "../../../app/src/drawing/cut-list.ts";
import type { Opening } from "../../../app/src/drawing/features.ts";
import { NO_STRIP, arrangeViews, placeBeside, roomOf, type ViewSpec } from "../../../app/src/drawing/layout.ts";
import type { ListRow } from "../../../app/src/drawing/parts.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import { LEAST_SHARE, fitLines } from "../../../app/src/drawing/text.ts";
import { legend, openingTable, titleBlock } from "../../../app/src/drawing/title.ts";
import type { SceneBox, SceneMark, SceneText, SheetWords } from "../../../app/src/drawing/types.ts";
import type { ViewKind } from "../../../app/src/drawing/viewspace.ts";
import { listWords, sheetWords } from "../../../app/src/drawing/words.ts";
import { catalogueOf, formatMessage, loadCatalogue, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { offeredLanguages, type Language } from "../../../app/src/i18n/registry.ts";
import { textBox } from "./scene-geometry.ts";
import { measure, settings, storedSheet } from "./sheet-helpers.ts";

const translator = (language: Language): Translate => (key, params) => formatMessage(lookup(catalogueOf(language), key), params);
const texts = (marks: readonly SceneMark[]): SceneText[] => marks.filter((m): m is SceneText => m.kind === "text");
/** Texts that are cut off or smaller than `size` allows. */
const poor = (marks: readonly SceneMark[], size: number): string[] => texts(marks).filter((t) => t.text.includes("…") || t.height < LEAST_SHARE * size - 1e-9).map((t) => `${t.text} ${(t.height / size).toFixed(2)}`);
const reach = (a: SceneBox, b: SceneBox): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const overlapping = (marks: readonly SceneMark[]): string[] => {
  const all = texts(marks).map((t) => ({ t, box: textBox(t) }));
  return all.flatMap((a, i) => all.slice(i + 1).filter((b) => reach(a.box, b.box)).map((b) => `${a.t.text} / ${b.t.text}`));
};
const right = (of: SceneText | Pick<SceneBox, "x" | "width">): number => {
  const box = "text" in of ? textBox(of) : of;
  return box.x + box.width;
};
/** The words that do not stand where they should. */
const outside = (marks: readonly SceneMark[], inside: (m: SceneText) => boolean): string[] => texts(marks).filter((m) => !inside(m)).map((m) => m.text);

const KINDS: readonly ViewKind[] = ["front", "top", "left", "right", "back", "bottom", "pictorial"];
const sheetOf = (paper: DrawingSheet["paper"], landscape: boolean): DrawingSheet => ({ id: "z1", paper, landscape, views: [], dimensions: [], title: {}, notes: [] });
const PAPERS = [["A4", false], ["A4", true], ["A3", true], ["A2", true]] as const;

it("knows all languages of the program", () => expect(offeredLanguages).toEqual(expect.arrayContaining(["de", "en", "es", "fr", "it", "ru"])));

describe.each([...offeredLanguages])("the words of a sheet in %s", (language) => {
  let words: SheetWords;
  let t: Translate;
  beforeAll(async () => {
    await loadCatalogue(language);
    t = translator(language);
    words = sheetWords(t, settings, language !== "en");
  });

  it("the title block, with every way to say which edges are banded", () => {
    for (const [paper, landscape] of PAPERS) for (const sides of [["front"], ["front", "left", "right"], ["front", "left", "right", "back"]] as const) {
      const { marks, fields } = titleBlock({ room: roomOf(paper, landscape, 0, 0), sheet: sheetOf(paper, landscape), scale: { paper: 1, model: 1000 }, projection: "first", sheetNumber: 12, sheetCount: 14, sides, defaults: { title: "", material: "" }, words, measure });
      const captions = new Set(Object.values(words.title));
      expect(poor(marks.filter((m) => m.kind === "text" && captions.has(m.text) && m.height <= 2.5), 2.5)).toEqual([]);
      expect(poor(marks.filter((m) => m.kind === "text" && !(captions.has(m.text) && m.height <= 2.5)), 3.5)).toEqual([]);
      expect(overlapping(marks)).toEqual([]);
      expect(outside(marks, (m) => right(m) <= right(fields.get((m.owner as { id: string }).id)!))).toEqual([]);
    }
  });

  it("the table of openings, also where a depth is not known", () => {
    const opening = (i: number, more: Partial<Opening>): Opening => ({ form: i % 2 ? "circle" : "rectangle", min: { x: 100 * i, y: 50, z: 0 }, max: { x: 100 * i + 60, y: 90, z: 19 }, edges: [], source: {}, ...more }) as unknown as Opening;
    for (const depths of [[{ through: true }, { depth: 5 }], [{ through: true }, {}], [{ depth: 5 }, { depth: 7 }], [{}, {}]]) {
      const box = roomOf("A3", true, 2, 0).table!;
      const marks = openingTable(box, depths.map((d, i) => opening(i, d)), { x: 0, y: 0, z: 0 }, words, measure);
      const head = marks.filter((m) => m.owner.kind === "table" && m.owner.id === "head");
      expect(poor(head, 2.5)).toEqual([]);
      expect(poor(marks.filter((m) => !head.includes(m)), 3.5)).toEqual([]);
      expect(overlapping(marks)).toEqual([]);
      expect(outside(marks, (m) => textBox(m).y >= box.y)).toEqual([]);
      expect(outside(head, (m) => textBox(m).y + textBox(m).height <= box.y + 7)).toEqual([]);
    }
  });

  it("the legend, on every paper", () => {
    const rows = [
      { text: words.stepFailed!("Extrusion 12, Bohrung 3") }, { text: words.partCount!(12, 24) }, { sign: "grain" as const, text: words.grain }, { sign: "sight" as const, text: words.sightEdge },
      { text: words.openingsThrough }, { text: words.doubtful }, { text: words.tooFine! }, { text: words.unexplained! },
    ];
    for (const [paper, landscape] of PAPERS) {
      const room = roomOf(paper, landscape, 0, 0);
      const marks = legend(room, rows, measure);
      expect(poor(marks, 3.5)).toEqual([]);
      expect(overlapping(marks)).toEqual([]);
      expect(outside(marks, (m) => right(m) <= right(room.legend) + 1e-6)).toEqual([]);
    }
  });

  it("the parts list, with new, unread and unmeasured parts, and without any", () => {
    const row = (i: number, more: Partial<ListRow> = {}): ListRow => ({ key: `z${i}`, part: `z${i}`, number: i, state: "ok", name: "A", material: "B", count: 2, size: { kind: "board", length: 1200, width: 600, thickness: 19 }, bodies: [], ...more });
    const { number: _number, ...plain } = row(4, { state: "new" }), { size: _size, ...unmeasured } = row(3);
    for (const rows of [[row(1), row(2, { state: "unknown" }), unmeasured, plain], [row(1)], []]) {
      const { pages, warnings } = cutList({ sheet: { ...sheetOf("A4", false), list: true }, rows, projection: "first", defaults: { title: "", material: "" }, words, list: listWords(t, settings), measure, firstPage: 1 });
      expect(warnings.filter((w) => w.kind === "nameCut")).toEqual([]);
      const marks = pages[0]!.scene.marks, own = (id: string) => marks.filter((m) => m.owner.kind === "table" && m.owner.id === id);
      expect(poor(own("head"), 2.5)).toEqual([]);
      expect(poor(own("z4"), 3.5)).toEqual([]);
      expect(poor([...own("footnote"), ...own("empty")], 3.5)).toEqual([]);
      expect(overlapping(marks)).toEqual([]);
      const { frame } = roomOf("A4", false, 0, 0);
      expect(outside(marks, (m) => right(m) <= right(frame))).toEqual([]);
    }
  });

  it("the names of the views, of narrow parts too", () => {
    const labelOf = (kind: ViewKind) => measure(words.views[kind], 3.5, false);
    for (const projection of ["first", "third"] as const) for (const width of [8, 19, 45, 120]) for (const strip of [NO_STRIP, { left: 17, right: 0, top: 10, bottom: 10 }]) {
      const box = { minU: 0, minV: 0, maxU: width, maxV: 60 };
      const specs = KINDS.map((kind, i): ViewSpec => ({ id: `z${i}`, kind, box, strip: i % 2 ? strip : NO_STRIP, label: labelOf(kind) }));
      const room = roomOf("A2", true, 0, 0).views;
      const { views, fits } = arrangeViews(specs, 1, room, projection);
      const names = views.map((v, i) => ({ x: v.x, y: v.y - specs[i]!.strip.top - 5.5, width: specs[i]!.label!, height: 4.4 }));
      expect(names.flatMap((a, i) => names.slice(i + 1).filter((b) => reach({ ...a, width: a.width + 1.9 }, b)))).toEqual([]);
      expect(names.flatMap((a, i) => views.filter((v, k) => k !== i && reach(a, v)))).toEqual([]);
      expect(fits && names.some((n) => right(n) >= right(room))).toBe(false);
    }
  });

  it("the name of a detail stands clear of its neighbours", () => {
    const label = measure(`${words.views.detail} Z, 1 : 10`, 3.5, false), room = roomOf("A3", true, 0, 0);
    const { places, fits } = placeBeside(Array.from({ length: 5 }, () => ({ width: 15, height: 15, label })), [], room);
    expect(fits).toBe(true);
    const names = places.map((p) => ({ x: p.x, y: p.y - 5.5, width: label + 1.9, height: 4.4 }));
    expect(names.flatMap((a, i) => names.slice(i + 1).filter((b) => reach(a, b)))).toEqual([]);
  });

  it("whole sheets", () => {
    for (const model of ["worktop", "bracket", "small-table"] as const) for (const way of ["base", "table"] as const) for (const [paper, landscape] of PAPERS) {
      const { input } = storedSheet(model, way, (s) => ({ ...s, paper, landscape }));
      const { marks } = buildScene({ ...input, defaults: { title: "", material: "" }, words });
      expect(poor(marks.filter((m) => m.owner.kind !== "title" && !(m.owner.kind === "table" && m.owner.id === "head")), 3.5)).toEqual([]);
      const names = marks.filter((m) => m.owner.kind === "view");
      expect(overlapping(names)).toEqual([]);
    }
  });
});

describe("a word of the program that is too long", () => {
  it("stays on one line down to the least size, then goes on a second one between its words, and only then is broken inside a word", () => {
    const wide = (text: string) => measure(text, 2.5, false);
    const one = fitLines(measure, "vom vorderen Rand", 2.5, false, wide("vom vorderen Rand") * 0.86, 2);
    expect([one.lines, one.height / 2.5 > 0.85]).toEqual([["vom vorderen Rand"], true]);
    expect(fitLines(measure, "vom vorderen Rand", 2.5, false, wide("vom vorderen") + 0.1, 2)).toEqual({ lines: ["vom vorderen", "Rand"], height: 2.5 });
    const { lines, height } = fitLines(measure, "Materialbezeichnung", 2.5, false, wide("Materialbez"), 2);
    expect([lines.length, lines.join(""), height]).toEqual([2, "Materialbezeichnung", 2.5]);
  });
});
