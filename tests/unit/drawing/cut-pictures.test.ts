// On request only: a sheet with a cutting line, a section, a detail, a stepped line and shortened views as a picture into _build/drawing-cuts/, to look at it. Run with
// HALFCUBE_DRAWING_PICTURES=1.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { expect, it } from "vitest";
import { repoRoot } from "../../../config/build-info.ts";
import type { DrawingScale, DrawingView } from "../../../app/src/document/types.ts";
import type { DrawingBox } from "../../../app/src/engine/generated/protocol.ts";
import { Taken } from "../../../app/src/drawing/clear.ts";
import { pointsAlong } from "../../../app/src/drawing/clip.ts";
import type { FlatArea, FlatCurve, ViewLine, ViewLines } from "../../../app/src/drawing/curves.ts";
import { detailBorder, detailCircle, detailLabel, detailLines, detailPaper } from "../../../app/src/drawing/detail.ts";
import { arrowPoints, drawLinear, paperView, type PaperView } from "../../../app/src/drawing/dimension.ts";
import { HATCH_WIDTH, hatchAreas, hatchPattern, type HatchOptions } from "../../../app/src/drawing/hatch.ts";
import { viewStrokes } from "../../../app/src/drawing/lines.ts";
import { lineCurve, stroke, text } from "../../../app/src/drawing/marks.ts";
import { cutLine, cutThrough, sectionLabel } from "../../../app/src/drawing/section.ts";
import { breakLines, breakOf, shortenLines, shortenedPapers, stretchesOf, suggestShorten } from "../../../app/src/drawing/shorten.ts";
import type { SceneBox, SceneMark, SceneOwner } from "../../../app/src/drawing/types.ts";
import { drawingAnswers } from "../../fixtures/drawing/drawing-answers.ts";
import { CORNER_BODIES, CORNER_BOX, cornerSection, polygon } from "./section-answers.ts";
import { sceneSvg } from "./scene-svg.ts";
import { FONTS, measure, words } from "./sheet-helpers.ts";

const owner: SceneOwner = { kind: "view", id: "z1" };
const view: DrawingView = { id: "z1", kind: "top", shown: [], omitted: [], sight: [], hidden: true };
const line = (curve: FlatCurve, visible = true, entry = 0): ViewLine => ({ curve, visible, entry, class: "sharp", name: JSON.stringify(curve) });
const exact = (box: DrawingBox, lines: ViewLine[]): ViewLines => ({ trust: "exact", doubts: [], leftOut: [], box, lines });
const title = (value: string, paper: SceneBox): SceneMark => text(owner, value, paper.x, paper.y - 3, { height: 3.5 });
const scale: DrawingScale = { paper: 1, model: 2 };

function hatching(areas: readonly FlatArea[], covers: readonly FlatArea[], paper: PaperView, options: HatchOptions = {}): SceneMark[] {
  const { hatchings, failed } = hatchAreas(areas, covers, paper, hatchPattern, options);
  expect(failed).toEqual([]);
  return hatchings.map((h) => stroke(owner, h.lines.map(([p, q]) => lineCurve(p.x, p.y, q.x, q.y)), HATCH_WIDTH));
}
const strokes = (lines: ViewLines, paper: PaperView): SceneMark[] => viewStrokes(view, lines, paper, CORNER_BODIES);

/** A distance between two places of the view along one direction, with its true length. */
function dimension(paper: PaperView, axis: "horizontal" | "vertical", from: readonly [number, number], to: readonly [number, number], side: "above" | "below" | "left" | "right", row = 0): SceneMark[] {
  const [u, v] = axis === "horizontal" ? [1, 0] : [0, 1], value = Math.abs((to[0] - from[0]) * u + (to[1] - from[1]) * v), label = words.number(value);
  const d = drawLinear(paper, { kind: "linear", a: { u: from[0], v: from[1] }, b: { u: to[0], v: to[1] }, direction: { u, v } }, { kind: "row", side, row }, undefined, label, measure(label, 3.5, false));
  return [
    stroke(owner, [...d.lines, ...d.extensions].map(([p, q]) => lineCurve(p.x, p.y, q.x, q.y))),
    ...d.arrows.map((a): SceneMark => ({ kind: "fill", owner, points: arrowPoints(a) })),
    text(owner, label, d.text.at.x, d.text.at.y, { height: 3.5, anchor: d.text.anchor, ...(d.text.upright ? { upright: true } : {}) }),
  ];
}

function corner(): SceneMark[] {
  const topBox = { minU: 0, minV: 0, maxU: 219, maxV: 200 }, top = paperView(topBox, 60, 20, 0.5);
  const dowels = [40, 160].flatMap((y) => [...polygon([7, y - 4], [37, y - 4], [37, y + 4], [7, y + 4]), ...polygon([7, y - 4], [39, y - 4], [39, y + 4], [7, y + 4])].map((c) => line(c, false)));
  const above = exact(topBox, [...polygon([0, 0], [219, 0], [219, 200], [0, 200]), ...polygon([19, 0], [19, 200]).slice(0, 1)].map((c) => line(c)).concat(dowels));
  const cut = cutThrough([{ u: -4, v: 40 }, { u: 226, v: 40 }], topBox)!;

  const section = cornerSection(), front = paperView(CORNER_BOX, 60, 160, 0.5), circle = { u: 23, v: 9.5, radius: 22 };
  const front19 = dimension(front, "vertical", [219, 0], [219, 19], "right");
  const mark = detailCircle(owner, front, circle, "Z", measure, { taken: new Taken(measure, [...strokes(section, front), ...front19]) });
  const left = [...dimension(top, "vertical", [0, 0], [0, 200], "left", 2), ...dimension(top, "vertical", [0, 0], [0, 40], "left")];
  const big = detailPaper(circle, 230, 40, { paper: 2, model: 1 });
  return [
    title(words.views.top, top), ...strokes(above, top), ...cutLine(owner, top, topBox, cut, "A", measure, { taken: new Taken(measure, [...strokes(above, top), ...left]) }).marks, ...left,
    title(sectionLabel(words, "A"), front), ...hatching(section.areas, section.covers, front, { clear: [mark.letterBox] }), ...strokes(section, front), ...mark.marks,
    ...front19,
    title(detailLabel(words, "Z", { paper: 2, model: 1 }), big), ...hatching(section.areas, section.covers, big, { within: circle }), ...strokes(detailLines(section, circle), big), detailBorder(owner, big, circle),
    ...dimension(big, "horizontal", [7, 5.5], [19, 5.5], "below"), ...dimension(big, "horizontal", [19, 5.5], [39, 5.5], "below"),
  ];
}

/** A plate with holes in two rows, cut with a step through both; a tube and a thin sheet beside it. */
function stepped(): SceneMark[] {
  const box = { minU: 0, minV: 0, maxU: 160, maxV: 90 }, top = paperView(box, 230, 160, 0.5);
  const holes = [[30, 25, 9], [80, 65, 14], [130, 25, 9]] as const;
  const cut = cutThrough([{ u: -5, v: 25 }, { u: 50, v: 25 }, { u: 50, v: 65 }, { u: 108, v: 65 }, { u: 108, v: 25 }, { u: 170, v: 25 }], box)!;
  const lines = exact(box, [...polygon([0, 0], [160, 0], [160, 90], [0, 90]), ...holes.map(([x, y, radius]): FlatCurve => ({ kind: "circle", center: { x, y }, radius }))].map((c) => line(c)));
  const below = paperView({ minU: 0, minV: 0, maxU: 160, maxV: 40 }, 230, 225, 0.5);
  const solids = [[0, 21], [39, 66], [94, 121], [139, 160]].map(([a, b]) => polygon([a!, 0], [b!, 0], [b!, 30], [a!, 30]));
  const areas: FlatArea[] = [{ entry: 0, border: solids.flat() }, { entry: 1, border: polygon([0, 30], [160, 30], [160, 32], [0, 32]) }];
  return [
    title(words.views.top, top), ...strokes(lines, top), ...cutLine(owner, top, box, cut, "B", measure, { taken: new Taken(measure, strokes(lines, top)) }).marks,
    title(sectionLabel(words, "B"), below), ...hatching(areas, [], below), ...strokes(exact(box, areas.flatMap((a) => a.border.map((c) => line(c, true, a.entry)))), below),
  ];
}

/** A long board from above, and the section along it, both shortened; and every kind of curve at the circle of a detail. */
function long(): SceneMark[] {
  const top = drawingAnswers("worktop").view("top"), box = top.box!, factor = 0.1;
  const b = breakOf(suggestShorten(top, box, factor, 150)!, box, factor)!, papers = shortenedPapers(b, box, 30, 25, factor), short = shortenLines(top, box, b);
  const boardBox = { minU: 0, minV: 0, maxU: 1200, maxV: 60 }, wave: FlatCurve = { kind: "spline", degree: 3, periodic: false, poles: [{ x: 0, y: 45 }, { x: 400, y: 90 }, { x: 800, y: 10 }, { x: 1200, y: 60 }], weights: [1, 1, 1, 1], knots: [0, 1], multiplicities: [4, 4] };
  const board = [...polygon([1200, 60], [1200, 0], [0, 0], [0, 45]).slice(0, 3), wave];
  const c = breakOf({ axis: "horizontal", low: 150, high: 200 }, boardBox, 0.4)!, cut = shortenedPapers(c, boardBox, 210, 40, 0.4);
  const lines = shortenLines(exact(boardBox, board.map((k) => line(k))), boardBox, c);
  const circle = { u: 0, v: 0, radius: 20 };
  const kinds: FlatCurve[] = [
    { kind: "circle", center: { x: -14, y: 8 }, radius: 11 }, { kind: "ellipse", center: { x: 12, y: 10 }, major: { x: 0.8, y: 0.6 }, longRadius: 16, shortRadius: 6 },
    { kind: "arc", center: { x: 0, y: -30 }, radius: 18, start: { x: 18, y: -30 }, end: { x: -18, y: -30 } }, { kind: "line", start: { x: -30, y: -4 }, end: { x: 30, y: -2 } },
    { kind: "spline", degree: 2, periodic: true, poles: [[-24, -18], [-4, -4], [6, -24], [24, -6], [4, 2], [-6, 26]].map(([x, y]) => ({ x: x!, y: y! })), weights: [1, 2, 1, 1, 2, 1], knots: [0, 1, 2, 3, 4, 5, 6], multiplicities: [1, 1, 1, 1, 1, 1, 1] },
  ];
  const all = exact({ minU: -30, minV: -30, maxU: 30, maxV: 30 }, kinds.map((k) => line(k))), big = detailPaper(circle, 230, 110, { paper: 2, model: 1 });
  return [
    title(words.views.top, papers.lines), ...strokes(short, papers.lines), ...breakLines(owner, b, short, papers.lines), ...dimension(papers.model, "horizontal", [box.minU, box.minV], [box.maxU, box.minV], "below"),
    title(`${words.views.section} C–C`, cut.lines), ...hatching([{ entry: 0, border: board }], [], cut.lines, { stretches: stretchesOf(c) }), ...strokes(lines, cut.lines), ...breakLines(owner, c, lines, cut.lines),
    ...dimension(cut.model, "horizontal", [0, 0], [1200, 0], "below"),
    title(detailLabel(words, "Z", { paper: 2, model: 1 }), big), ...strokes(detailLines(all, circle), big), detailBorder(owner, big, circle),
  ];
}

/** The help that writes the SVG draws a spline as its poles: give it points on the curve instead. */
const drawn = (marks: readonly SceneMark[]): SceneMark[] =>
  marks.map((m) => (m.kind === "stroke" ? { ...m, curves: m.curves.flatMap((c) => (c.kind === "spline" ? [pointsAlong(c, 0.02)].flatMap((p) => p.slice(1).map((q, i) => lineCurve(p[i]!.x, p[i]!.y, q.x, q.y))) : [c])) } : m));

it.runIf(process.env["HALFCUBE_DRAWING_PICTURES"] === "1")("writes the pictures", async () => {
  const folder = join(repoRoot, "_build", "drawing-cuts");
  mkdirSync(folder, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  try {
    for (const [name, marks] of [["corner", [...corner(), ...stepped()]], ["long", long()]] as const) {
      const svg = sceneSvg({ width: 420, height: 297, scale, marks: drawn(marks), views: new Map(), dimensions: new Map(), fields: new Map(), warnings: [], pending: false }, FONTS.regular, 5);
      writeFileSync(join(folder, `${name}.svg`), svg);
      const page = await browser.newPage({ viewport: { width: 2100, height: 1485 } });
      await page.setContent(`<body style="margin:0">${svg}</body>`);
      await page.evaluate(() => document.fonts.ready);
      const picture = await page.screenshot({ path: join(folder, `${name}.png`) });
      expect(picture.length).toBeGreaterThan(10_000);
    }
  } finally {
    await browser.close();
  }
}, 60_000);
