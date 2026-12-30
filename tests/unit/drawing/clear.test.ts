// Whether a word has room is measured on the lines as they are drawn: a spline where it runs and not where its control points lie, an arc only as far as it goes, and a
// millimetre is a whole one.
import { describe, expect, it } from "vitest";
import { Taken } from "../../../app/src/drawing/clear.ts";
import type { FlatCurve, SplineCurve } from "../../../app/src/drawing/curves.ts";
import { holeTablePlace } from "../../../app/src/drawing/hole-table.ts";
import { lineCurve, stroke, text } from "../../../app/src/drawing/marks.ts";
import type { SceneBox, SceneOwner } from "../../../app/src/drawing/types.ts";
import { measure } from "./sheet-helpers.ts";

const owner: SceneOwner = { kind: "view", id: "z1" };
const takenBy = (...curves: FlatCurve[]) => new Taken(measure, [stroke(owner, curves)]);
const box = (x: number, y: number, width = 10, height = 4): SceneBox => ({ x, y, width, height });

/** From (0, 50) to (100, 50), its two control points far away at y = -50 and 150: it swings between about y = 21 and 79. */
const swing: SplineCurve = { kind: "spline", degree: 3, periodic: false, poles: [{ x: 0, y: 50 }, { x: 33, y: -50 }, { x: 67, y: 150 }, { x: 100, y: 50 }], weights: [1, 1, 1, 1], knots: [0, 1], multiplicities: [4, 4] };

describe("a spline", () => {
  it("is in the way where it runs, between two far control points", () => {
    // At x = 21.4 the curve is at its top, y = 21.1; the way between the control points passes far above.
    expect(takenBy(swing).isFree(box(17, 19))).toBe(false);
  });

  it("is not in the way where only the lines between its control points are", () => {
    // Half way between the first two control points: (16.5, 0).
    expect(takenBy(swing).isFree(box(12, -2))).toBe(true);
  });

  it("that is broken counts with its control points", () => {
    const broken: SplineCurve = { ...swing, multiplicities: [2, 2] };
    expect([takenBy(broken).isFree(box(12, -2)), takenBy(broken).isFree(box(200, 200))]).toEqual([false, true]);
  });
});

describe("a millimetre is a whole one", () => {
  it.each([
    ["a line", lineCurve(-50, 0, 50, 0)],
    ["the lowest place of a circle", { kind: "circle", center: { x: 0, y: -300 }, radius: 300 }],
    ["the lowest place of an ellipse", { kind: "ellipse", center: { x: 0, y: -40 }, major: { x: 1, y: 0 }, longRadius: 400, shortRadius: 40 }],
  ] as [string, FlatCurve][])("to %s", (_, curve) => {
    const at = (gap: number) => takenBy(curve).isFree(box(-5, gap));
    expect([at(0.96), at(0.995), at(1.03)]).toEqual([false, false, true]);
  });
});

it("an arc is in the way on its own side only, as the eye sees it: counter-clockwise from its start", () => {
  // From the right over the top to the left.
  const ends = { start: { x: 20, y: 0 }, end: { x: -20, y: 0 } };
  const upper: FlatCurve = { kind: "arc", center: { x: 0, y: 0 }, radius: 20, ...ends };
  const flat: FlatCurve = { kind: "ellipseArc", center: { x: 0, y: 0 }, major: { x: 1, y: 0 }, longRadius: 20, shortRadius: 10, ...ends };
  const free = (curve: FlatCurve, y: number) => takenBy(curve).isFree(box(-5, y - 2));
  expect([free(upper, -20), free(upper, 20), free(flat, -10), free(flat, 10)]).toEqual([false, true, false, true]);
  expect([free({ ...upper, clockwise: true }, -20), free({ ...upper, clockwise: true }, 20)]).toEqual([true, false]);
});

it("a shelf reads as one with a straight line at its height, never with a piece of a curve", () => {
  const shelf = [{ x: 0, y: 0 }, { x: 10, y: 0 }] as const;
  expect(takenBy(lineCurve(12, 1, 30, 1)).runsOn(shelf)).toBe(true);
  for (let radius = 1; radius < 40; radius += 0.7) expect(takenBy({ kind: "circle", center: { x: 14, y: radius + 1 }, radius }).runsOn(shelf)).toBe(false);
});

it("a word keeps away from another one", () => {
  const taken = new Taken(measure, [text(owner, "30", 0, 0)]);
  expect([taken.isFree(box(1, -3)), taken.isFree(box(20, -3))]).toEqual([false, true]);
});

it("many splines on a sheet take little time", () => {
  // Two thousand of them, each somewhere else, and two hundred words that look for a place.
  const many = Array.from({ length: 2000 }, (_, i): FlatCurve => ({ ...swing, poles: swing.poles.map((p) => ({ x: p.x * 0.2 + (i % 50) * 8, y: p.y * 0.1 + Math.floor(i / 50) * 7 })) }));
  const started = performance.now(), taken = takenBy(...many);
  for (let i = 0; i < 200; i++) taken.isFree(box((i * 37) % 400, (i * 53) % 280));
  expect(performance.now() - started).toBeLessThan(1500);
});

describe("a sheet at its limits", () => {
  it("finds the place of a long table among many words without holding up the window", () => {
    const marks = Array.from({ length: 10_000 }, (_, i) => text(owner, "W", (i % 200) * 10, Math.floor(i / 200) * 40));
    const lines = Array.from({ length: 50_000 }, (_, i) => stroke(owner, [lineCurve((i * 37) % 2000, (i * 91) % 2000, ((i * 37) % 2000) + 5, (i * 91) % 2000)]));
    const taken = new Taken(measure, [...marks, ...lines]), from = performance.now();
    expect(holeTablePlace({ width: 100, height: 700 }, box(0, 0, 2000, 2000), taken, [])).toEqual({ x: 5, y: 5 });
    expect(performance.now() - from).toBeLessThan(3000);
  }, 60_000);

  it("holds a word against hundreds of large circles quickly, and still finds each of them", () => {
    const circles = Array.from({ length: 300 }, (_, i): FlatCurve => ({ kind: "circle", center: { x: 0, y: 0 }, radius: 1200 + 2 * i }));
    const taken = takenBy(...circles), from = performance.now();
    // Between two circles there is no room for a word; within the smallest one there is.
    const wrong = Array.from({ length: 4000 }, (_, i) => i).filter((i) => taken.isFree(box(0, i % 2 ? 1201 + (i % 500) : i % 1100)) === (i % 2 === 1));
    expect(wrong).toEqual([]);
    expect(performance.now() - from).toBeLessThan(3000);
  }, 60_000);

  it("looks at everything a large box covers", () => {
    const taken = new Taken(measure, [text(owner, "W", 900, 1500), ...Array.from({ length: 400 }, (_, i) => text(owner, "W", 1990, 5 * i))]);
    expect([taken.isFree(box(880, 0, 60, 1600)), taken.isFree(box(0, 0, 800, 1900)), taken.isFree(box(880, 0, 60, 1400))]).toEqual([false, true, true]);
  });
});
