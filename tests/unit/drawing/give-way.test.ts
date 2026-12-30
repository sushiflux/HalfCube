// Lines that make way for the numbers of other dimensions, and the spot a number with a tolerance takes along its own line.
import { describe, expect, it } from "vitest";
import type { FlatPoint } from "../../../app/src/drawing/curves.ts";
import { arrowPoints, boxesOverlap, crossesBox, drawAngle, drawLinear, paperView, type DrawnDimension, type Segment, type TextSpot } from "../../../app/src/drawing/dimension.ts";
import { clearSpot, givesWay, makesWay, type NumberRoom } from "../../../app/src/drawing/give-way.ts";
import type { SceneBox } from "../../../app/src/drawing/types.ts";
import { random } from "./flat-curves.ts";

const box = (x: number, y: number, width: number, height: number): SceneBox => ({ x, y, width, height });
const level = (from: number, to: number, y = 0): Segment => [{ x: from, y }, { x: to, y }];
const lengthOf = ([p, q]: Segment): number => Math.hypot(q.x - p.x, q.y - p.y);
const view = paperView({ minU: 0, minV: 0, maxU: 100, maxV: 60 }, 100, 100, 1);
const across = (from: number, to: number) => ({ kind: "linear" as const, direction: { u: 1, v: 0 }, a: { u: from, v: 0 }, b: { u: to, v: 0 } });
const distance = (from: number, to: number, row: number, width = 6, textAt?: "a" | "b") => (spot?: TextSpot): DrawnDimension =>
  drawLinear(view, across(from, to), { kind: "row", side: "below", row }, textAt, "x", width, spot);

describe("a line that runs through a text", () => {
  it("stops 0.6 mm before it and goes on behind it", () => {
    expect(givesWay(level(0, 50), [box(20, -2, 10.4, 4)])).toEqual([level(0, 19.4), level(31, 50)]);
    // Two texts close to each other leave no crumb between them.
    expect(givesWay(level(0, 50), [box(20, -2, 10.4, 4), box(32, -2, 5.4, 4)])).toEqual([level(0, 19.4), level(38, 50)]);
  });

  it("is left alone when it only passes by", () => {
    const line = level(0, 50);
    for (const b of [box(20, 0, 10, 4), box(20, -4.2, 10, 4), box(51, -2, 9, 4)]) expect(givesWay(line, [b])).toEqual([line]);
  });

  it("keeps what lies around an arrow", () => {
    expect(givesWay(level(0, 50), [box(-1, -2, 10.4, 4)], [{ x: 0, y: 0 }], 4.5)).toEqual([level(0, 4.5), level(10, 50)]);
    // An arrow somewhere else keeps nothing.
    expect(givesWay(level(0, 50), [box(-1, -2, 10.4, 4)], [{ x: 0, y: 5 }], 4.5)).toEqual([level(10, 50)]);
  });

  it("at any angle: no piece in a text but at an arrow, nothing gone but near one, and no crumbs", () => {
    const next = random(9);
    for (let i = 0; i < 500; i++) {
      const p = { x: next() * 100, y: next() * 100 }, q = { x: next() * 100, y: next() * 100 }, boxes = Array.from({ length: 4 }, () => box(next() * 90, next() * 90, 2 + next() * 20, 2 + next() * 8));
      const pieces = givesWay([p, q], boxes, [p], 4.5), way = { x: (q.x - p.x) / lengthOf([p, q]), y: (q.y - p.y) / lengthOf([p, q]) };
      const on = (e: FlatPoint) => (e.x - p.x) * way.x + (e.y - p.y) * way.y;
      for (const piece of pieces) {
        expect(lengthOf(piece)).toBeGreaterThan(0.99);
        expect(Math.abs(on(piece[0])) < 1e-9 || !boxes.some((b) => crossesBox(piece, b))).toBe(true);
      }
      for (let t = 0; t <= lengthOf([p, q]); t += 0.5) {
        const at = { x: p.x + way.x * t, y: p.y + way.y * t };
        const drawn = pieces.some((s) => t >= on(s[0]) - 1e-6 && t <= on(s[1]) + 1e-6);
        // 0.6 mm around a text, and pieces shorter than 1 mm between two of them.
        expect(drawn || (t > 4.5 && boxes.some((b) => boxesOverlap(b, { ...at, width: 0, height: 0 }, 1.61)))).toBe(true);
      }
    }
  });
});

describe("a whole dimension", () => {
  it("keeps its number and its arrows, and is the same one when nothing is in the way", () => {
    const d = distance(0, 80, 1)();
    expect(makesWay(d, [d.textBox])).toBe(d);
    expect(makesWay(d, [d.textBox, box(0, 0, 9, 9)])).toBe(d);
    // On the dimension line, on its left arrow and on its right extension line.
    const made = makesWay(d, [box(115, 175, 6, 5), box(98, 174, 6, 5), box(178, 165, 6, 5)]);
    expect([made.text, made.textBox, made.arrows]).toEqual([d.text, d.textBox, d.arrows]);
    expect(made.lines[0]![0]).toEqual({ x: 100, y: 177 });
    expect(made.lines.at(-1)![1]).toEqual({ x: 180, y: 177 });
    expect(made.extensions).toHaveLength(4);
    // 1.5 mm of an extension line stay on both sides of its arrow.
    expect(made.extensions.some(([p, q]) => p.x === 100 && p.y <= 175.5 && q.y >= 178.5)).toBe(true);
    for (const a of made.arrows) expect(made.lines.some((l) => arrowPoints(a).slice(1).every((p) => p.x > Math.min(l[0].x, l[1].x) - 1e-6 && p.x < Math.max(l[0].x, l[1].x) + 1e-6))).toBe(true);
  });

  it("an arc makes way like a line", () => {
    const d = drawAngle(view, { kind: "angle", u: 0, v: 0, legs: [{ du: 1, dv: 0, reach: [0, 60] }, { du: 0, dv: 1, reach: [0, 60] }], sector: 0 }, 40, "90°", 7, []);
    const [arc] = d.curves!;
    if (arc?.kind !== "arc") throw new Error("no arc");
    // Its middle lies at 45 degrees.
    const middle = { x: arc.center.x + 40 * Math.SQRT1_2, y: arc.center.y - 40 * Math.SQRT1_2 };
    const pieces = makesWay(d, [box(middle.x - 3, middle.y - 2, 6, 4)]).curves!;
    expect(pieces).toHaveLength(2);
    expect(pieces[0]).toMatchObject({ kind: "arc", radius: 40, start: arc.start });
    expect(pieces[1]).toMatchObject({ kind: "arc", radius: 40, end: arc.end });
    expect(makesWay(d, [box(arc.center.x + 5, arc.center.y - 9, 4, 4)]).curves).toEqual([arc]);
  });
});

describe("the spot of a number along its own line", () => {
  const room = (more: Partial<NumberRoom> = {}): NumberRoom => ({ others: [], isFree: () => true, blocked: [], frame: box(0, 0, 400, 300), ...more });

  it("is the usual one while nothing is there", () => {
    expect(clearSpot(distance(0, 80, 0, 20), undefined, room())).toBeUndefined();
    expect(clearSpot(distance(0, 10, 0, 20), undefined, room())).toBeUndefined();
  });

  it("moves between the arrows, no further than it has to", () => {
    const draw = distance(0, 80, 0, 20), taken = box(140, 160, 6, 9);
    const spot = clearSpot(draw, undefined, room({ isFree: (b) => !boxesOverlap(b, taken, 0) }))!;
    expect(spot).toEqual({ shift: -10 });
    expect(boxesOverlap(draw(spot).textBox, taken, 0)).toBe(false);
    expect(draw(spot).arrows).toEqual(draw().arrows);
  });

  it("goes to the other end or further out, but not to the other end when the user chose one", () => {
    const short = distance(40, 50, 0, 20), beyond = short().textBox, isFree = (b: SceneBox) => !boxesOverlap(b, beyond, 0);
    expect(clearSpot(short, undefined, room({ isFree }))).toEqual({ end: "a", shift: 0 });
    const chosen = clearSpot(distance(40, 50, 0, 20, "b"), "b", room({ isFree }))!;
    expect(chosen.end).toBe("b");
    expect(chosen.shift).toBeGreaterThanOrEqual(20);
  });

  it("rather lets a line make way than stand on a number or an arrow", () => {
    // The usual spot lies on the arrow of the next dimension; its extension line may be crossed.
    const other = distance(0, 62, 0, 6)(), draw = distance(40, 50, 0, 20);
    const spot = clearSpot(draw, undefined, room({ others: [other] })), own = draw(spot);
    expect(boxesOverlap(own.textBox, other.textBox)).toBe(false);
    for (const a of other.arrows) expect(boxesOverlap(own.textBox, { ...a.tip, width: 0, height: 0 })).toBe(false);
  });

  it("is looked for on the sheet only, however long the line is", () => {
    // 10 km of paper: a part of 10 m at 1000:1. Every spot along it would be looked at for minutes, or not fit into any list.
    const taken = box(0, 0, 400, 300);
    for (const [from, to] of [[0, 1e7], [-1e7, 100], [-5e9, 5e9]] as const) {
      const long = distance(from, to, 0, 20);
      let drawn = 0;
      const draw = (spot?: TextSpot) => (drawn++, long(spot));
      expect(clearSpot(draw, undefined, room({ isFree: (b) => !boxesOverlap(b, taken, 0) }))).toBeUndefined();
      expect(drawn).toBeLessThan(15_000);
    }
  });

  it("is found on the sheet when the middle of the line lies far off it", () => {
    const draw = distance(0, 3000, 0, 20), spot = clearSpot(draw, undefined, room())!, { textBox } = draw(spot);
    expect(textBox.x >= 0 && textBox.x + textBox.width <= 400).toBe(true);
  });

  it("stays on the sheet", () => {
    const draw = distance(40, 50, 0, 20), spot = clearSpot(draw, undefined, room({ frame: box(0, 0, 160, 300) }));
    expect(spot).toEqual({ end: "a", shift: 0 });
  });
});
