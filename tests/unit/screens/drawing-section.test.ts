// Sections and details drawn on the sheet: from a place on the paper into a view and back, which hole centres hold on to the pointer, what the line looks like before it
// is finished, and what a drag or a new step makes of it.
import { describe, expect, it } from "vitest";
import { bentThrough } from "../../../app/src/drawing/bend.ts";
import type { DrawingCut, DrawingView } from "../../../app/src/document/types.ts";
import { paperView } from "../../../app/src/drawing/dimension.ts";
import { frameOf, type ViewFrame } from "../../../app/src/drawing/frames.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import { cutThrough } from "../../../app/src/drawing/section.ts";
import type { SceneOwner } from "../../../app/src/drawing/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { viewTitle } from "../../../app/src/screens/main/drawing/drawing-words.ts";
import {
  bendPointAt,
  bentCrosses,
  cornerOf,
  crosses,
  detailScales,
  draggedPiece,
  draggedSteps,
  firstPointer,
  gridOf,
  holdsOfPoints,
  holeCentres,
  linePointAt,
  loose,
  openLine,
  placeInside,
  pointsOf,
  roundTo,
  stepPlace,
  viewFor,
  viewPointAt,
  withPiece,
  withStep,
  withSteps,
  type HoleCentre,
  type Reach,
} from "../../../app/src/screens/main/drawing/section/section-geometry.ts";
import { measure, storedSheet } from "../drawing/sheet-helpers.ts";

const { input, sheet } = storedSheet("cabinet-corner");
const scene = buildScene(input);
const viewOf = (kind: DrawingView["kind"]) => sheet.views.find((v) => v.kind === kind)!;
const frame = (kind: DrawingView["kind"]): ViewFrame => frameOf(input, scene, viewOf(kind).id)!;
const reach: Reach = { near: 5, level: 7, grid: 1 };
const BOX = { minU: 0, minV: 0, maxU: 200, maxV: 100 };
const line = (...points: [number, number][]) => cutThrough(points.map(([u, v]) => ({ u, v })), BOX)!;
const hole = (u: number, v: number, more: Partial<HoleCentre> = {}): HoleCentre => ({ u, v, anchor: { kind: "edge", at: { body: "b1" }, edge: `at${u}` }, ...more });

describe("from the paper into a view", () => {
  it("finds the place that is drawn there, also in a shortened view", () => {
    for (const kind of ["top", "front", "left"] as const) {
      const { model } = frame(kind).papers;
      const { u, v } = viewPointAt(model, model.at(37.5, -12.25));
      expect([kind, u, v].map((x) => (typeof x === "number" ? Math.round(x * 1e6) / 1e6 : x))).toEqual([kind, 37.5, -12.25]);
    }
    const short = storedSheet("worktop", "base", (s) => ({ ...s, views: s.views.map((v) => (v.kind === "top" ? { ...v, shorten: { axis: "horizontal" as const, low: 300, high: 300 } } : v)) }));
    const { model } = frameOf(short.input, buildScene(short.input), short.sheet.views.find((v) => v.kind === "top")!.id)!.papers;
    for (const u of [100, 2400]) expect(viewPointAt(model, model.at(u, 50)).u).toBeCloseTo(u, 5);
  });

  it("rounds to steps that can be told apart on the paper", () => {
    expect([1, 0.5, 0.1, 0.05, 2, 10].map(gridOf)).toEqual([0.1, 1, 1, 10, 0.1, 0.01]);
    expect(roundTo(-0.2, 1)).toBe(0);
    expect(roundTo(12.34, 0.1)).toBe(12.3);
  });

  it("takes the nearest view, for a section also from beside it", () => {
    const top = scene.views.get(viewOf("top").id)!;
    const beside = { x: top.x - 10, y: top.y + top.height / 2 };
    expect(viewFor("section", scene, sheet.views, beside)).toBe(viewOf("top").id);
    expect(viewFor("detail", scene, sheet.views, beside)).toBeNull();
    expect(viewFor("detail", scene, sheet.views, { x: top.x + 5, y: beside.y })).toBe(viewOf("top").id);
    expect(viewFor("section", scene, sheet.views, { x: 0, y: 0 })).toBeNull();
  });

  it("lets only the six straight views have a section, and no detail have a detail", () => {
    const views = (["pictorial", "section", "detail"] as const).map((kind) => ({ ...viewOf("top"), kind }));
    const [box] = [...scene.views.values()], middle = { x: box!.x + 1, y: box!.y + 1 };
    const only = { views: new Map([[views[0]!.id, box!]]) };
    expect(views.map((v) => [viewFor("section", only, [v], middle) !== null, viewFor("detail", only, [v], middle) !== null])).toEqual([[false, true], [false, true], [false, false]]);
  });

  it("starts the keyboard beside the view from above", () => {
    const top = scene.views.get(viewOf("top").id)!, at = firstPointer("section", scene, sheet.views);
    expect(at.x).toBeLessThan(top.x);
    expect(viewFor("section", scene, sheet.views, at)).toBe(viewOf("top").id);
  });
});

describe("hole centres", () => {
  it("has the axis of a dowel that is seen from the side, and only where it is shown", () => {
    const axes = holeCentres(frame("front"), input.answers.bodies).filter((c) => c.only);
    expect(axes.length).toBeGreaterThan(0);
    for (const c of axes) {
      expect(c.v).toBeCloseTo(9.5, 6);
      expect(Math.abs(c.only!.v)).toBeCloseTo(1, 9);
      expect(c.anchor.kind).toBe("face");
    }
    const { view, whole } = frame("front"), { hidden: _hidden, ...plain } = view;
    expect(holeCentres({ view: plain, whole }, input.answers.bodies)).toEqual([]);
  });

  it("hold the start of a line beside the part in one height with them", () => {
    const at = linePointAt([], { u: -20, v: 48 }, BOX, [hole(60, 50)], reach);
    expect([at.u, at.v, at.held?.u]).toEqual([-20, 50, 60]);
    expect(linePointAt([], { u: 62, v: 48 }, BOX, [hole(60, 50)], reach)).toMatchObject({ u: 60, v: 50 });
    // Not across: an axis that runs level says nothing about how far to the left a line stands.
    expect(linePointAt([], { u: 61, v: 120 }, BOX, [hole(60, 50, { only: { u: 0, v: 1 } })], reach).held).toBeUndefined();
  });

  it("a held piece names what it hangs on", () => {
    const h = hole(60, 50), points = [{ u: -20, v: 50, held: h }, { u: 220, v: 50 }];
    expect(holdsOfPoints(cutThrough(points, BOX)!, points)).toEqual([{ leg: 0, to: h.anchor }]);
    expect(holdsOfPoints(line([-20, 20], [220, 20]), points)).toEqual([]);
  });
});

describe("a line while it is drawn", () => {
  it("is level when it nearly is, and slanted when it is meant so", () => {
    const start = [{ u: -20, v: 50 }];
    expect(linePointAt(start, { u: 220, v: 54 }, BOX, [], reach)).toEqual({ u: 220, v: 50 });
    expect(linePointAt(start, { u: 150, v: 90 }, BOX, [], reach)).toEqual({ u: 150, v: 90 });
    expect(linePointAt([{ u: 50, v: 120 }], { u: 53, v: -20 }, BOX, [], reach)).toEqual({ u: 50, v: -20 });
  });

  it("has its arrow and its letter at the start only", () => {
    const paper = paperView(BOX, 40, 40, 1), owner: SceneOwner = { kind: "cutLine", id: "a", view: "v" };
    const { marks, start } = openLine(owner, paper, BOX, line([-20, 50], [120, 50]), "A", measure);
    const texts = marks.filter((m) => m.kind === "text");
    expect(texts.map((m) => m.text)).toEqual(["A"]);
    expect(texts[0]!.at.x).toBeLessThan(paper.at(100, 0).x);
    expect(start!.x).toBeLessThan(paper.at(0, 0).x + 1);
  });

  it("must cut something", () => {
    expect(crosses(line([-20, 50], [220, 50]), BOX)).toBe(true);
    expect(crosses(line([-20, 130], [220, 130]), BOX)).toBe(false);
  });
});

describe("a line that is changed", () => {
  const cut = line([-20, 20], [100, 20], [100, 60], [220, 60]);

  it("moves one piece across itself, onto a hole near it or to a round number", () => {
    expect(cut.legs.map((l) => l.at)).toEqual([20, 60]);
    expect(draggedPiece(cut, 1, { x: 30, y: -10.2 }, 1, [], reach)).toEqual({ at: 70 });
    const h = hole(150, 72);
    expect(draggedPiece(cut, 1, { x: 0, y: -10 }, 1, [h], reach)).toEqual({ at: 72, held: h });
    expect(withPiece(cut, 1, 70).legs.map((l) => l.at)).toEqual([20, 70]);
  });

  it("keeps a step inside of the part", () => {
    expect(draggedSteps(cut, 0, { x: 15, y: 99 }, 1, BOX)).toEqual([115]);
    expect(draggedSteps(cut, 0, { x: 900, y: 0 }, 1, BOX)[0]).toBeLessThan(200);
    expect(withSteps(cut, [115]).legs[0]!.to).toBe(115);
  });

  it("gets one more step where it was clicked, and drawing its corners again gives the same line", () => {
    const place = stepPlace(cut, { u: 150, v: 61 }, BOX, 1)!;
    expect(place).toEqual({ piece: 1, on: 150 });
    const next = withStep(cut, place, 90);
    expect(next.legs).toEqual([{ at: 20, to: 100 }, { at: 60, to: 150 }, { at: 90 }]);
    const again = cutThrough(pointsOf(next, BOX, 0.5), BOX)!;
    expect(again.legs.map((l) => [Math.round(l.at * 1e6) / 1e6, l.to === undefined ? null : Math.round(l.to * 1e6) / 1e6])).toEqual([[20, 100], [60, 150], [90, null]]);
    expect(again.along).toEqual(cut.along);
    expect(stepPlace(cut, { u: 100, v: 20 }, BOX, 1)).toBeNull();
    expect(stepPlace(cut, { u: 250, v: 60 }, BOX, 1)).toBeNull();
  });

  it("hangs on nothing in its preview", () => {
    const held = { ...cut, legs: cut.legs.map((l) => ({ ...l, hold: { anchor: hole(1, 1).anchor, u: 1, v: 1 } })) };
    expect(loose(held).legs).toEqual(cut.legs);
  });
});

describe("details", () => {
  it("offer the scales from that of the sheet on, and the one they have", () => {
    const list = detailScales({ paper: 1, model: 2 }, { paper: 3, model: 1 });
    expect(list).toContainEqual({ paper: 3, model: 1 });
    expect(list.at(-1)).toEqual({ paper: 1, model: 2 });
  });

  it("stay inside of the frame of the sheet", () => {
    const room = { x: 10, y: 10, width: 200, height: 100 };
    expect(placeInside({ x: 0, y: 300 }, { width: 40, height: 20 }, room)).toEqual({ x: 30, y: 100 });
    expect(placeInside({ x: 0, y: 50 }, { width: 400, height: 20 }, room)).toEqual({ x: 110, y: 50 });
  });
});

it("a section is named by its letter at both ends, a detail by its one", () => {
  const { t } = makeState("de"), view = viewOf("top");
  expect([viewTitle(t, { ...view, kind: "section", letter: "B" }), viewTitle(t, { ...view, kind: "detail", letter: "Z" }), viewTitle(t, view)]).toEqual(["Schnitt B–B", "Einzelheit Z", "Draufsicht"]);
});

describe("a line with a bend", () => {
  const bent = () => bentThrough([{ u: -10, v: 50 }, { u: 100, v: 50 }, { u: 160, v: 90 }], BOX) as DrawingCut;

  it("takes the point that turns it onto a hole, level or upright from the bend, or to a round number", () => {
    const centres = [hole(150, 80), hole(100, 10, { only: { u: 1, v: 0 } })];
    expect(bendPointAt({ u: 100, v: 50 }, { u: 152, v: 82 }, centres, reach)).toMatchObject({ u: 150, v: 80, held: centres[0] });
    // A hole seen from the side has no place of its own to run through.
    expect(bendPointAt({ u: 100, v: 50 }, { u: 101, v: 12 }, centres, reach)).toEqual({ u: 100, v: 12 });
    expect(bendPointAt({ u: 100, v: 50 }, { u: 160.4, v: 53.2 }, [], reach)).toEqual({ u: 160, v: 50 });
    expect(bendPointAt({ u: 100, v: 50 }, { u: 130.6, v: 80.2 }, [], reach)).toEqual({ u: 131, v: 80 });
    expect(bendPointAt(null, { u: 130.6, v: 52 }, [], reach)).toEqual({ u: 131, v: 52 });
  });

  it("says where it turns and whether it still runs across the view on both sides", () => {
    const cut = bent();
    expect(cornerOf(cut)).toEqual({ u: 100, v: 50 });
    expect(bentCrosses(cut, BOX)).toBe(true);
    expect(bentCrosses({ ...cut, bend: { ...cut.bend!, at: 260, to: { u: 300, v: 90 } } }, BOX)).toBe(false);
    expect(bentCrosses({ ...cut, bend: undefined }, BOX)).toBe(false);
  });

  it("keeps its bend in a preview, which hangs on nothing", () => {
    const cut = bent(), anchor = hole(1, 1).anchor;
    const held: DrawingCut = { ...cut, bend: { ...cut.bend!, end: 40, hold: { anchor, offset: 0 } as never, toHold: { anchor } as never } };
    expect(loose(held).bend).toEqual({ at: cut.bend!.at, to: cut.bend!.to, end: 40 });
    expect(withPiece(held, 0, 30).bend).toEqual({ at: cut.bend!.at, to: cut.bend!.to, end: 40 });
    expect("bend" in loose(line([0, 50], [200, 50]))).toBe(false);
  });
});
