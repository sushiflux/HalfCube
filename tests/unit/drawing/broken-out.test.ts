// Broken-out places: a drawn line becomes an outline, outline and depth follow the part, what speaks against asking the engine, and which places open nothing.
import { describe, expect, it } from "vitest";
import { outlineIssue } from "../../../app/src/document/outline.ts";
import type { DrawingBrokenOut, DrawingViewPoint, Vec3 } from "../../../app/src/document/types.ts";
import { brokenOutIssues, brokenOutRequest, depthOn, emptyBrokenOuts, followBrokenOuts, outlineOf, outlinesMeet, sightReach } from "../../../app/src/drawing/broken-out.ts";
import { readSection, type SectionLines } from "../../../app/src/drawing/curves.ts";
import { VIEW_DIRECTIONS } from "../../../app/src/drawing/requests.ts";
import { basisOf, toView } from "../../../app/src/drawing/viewspace.ts";
import type { DrawingAnchorResult, DrawingShape } from "../../../app/src/engine/generated/protocol.ts";
import { commandProblems } from "../engine/helpers/schema.ts";
import { random } from "./flat-curves.ts";
import { polygon, writtenSection, type WrittenLine } from "./section-answers.ts";

const SIDES = ["top", "front", "left", "right", "back", "bottom"] as const;
const points = (...list: readonly (readonly [number, number])[]): DrawingViewPoint[] => list.map(([u, v]) => ({ u, v }));
const square = (u: number, v: number, size = 10): DrawingViewPoint[] => points([u, v], [u + size, v], [u + size, v + size], [u, v + size]);
const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const edge = { kind: "edge" as const, at: { body: "b1" }, edge: "e" };
const ok = (shape: DrawingShape): DrawingAnchorResult => ({ state: "ok", shape });
/** How far a point lies from a closed outline. */
const off = (p: DrawingViewPoint, outline: readonly DrawingViewPoint[]): number =>
  Math.min(...outline.map((a, i) => {
    const b = outline[(i + 1) % outline.length]!, long = (b.u - a.u) ** 2 + (b.v - a.v) ** 2, t = Math.min(1, Math.max(0, ((p.u - a.u) * (b.u - a.u) + (p.v - a.v) * (b.v - a.v)) / long));
    return Math.hypot(p.u - a.u - t * (b.u - a.u), p.v - a.v - t * (b.v - a.v));
  }));

describe("the outline of a drawn line", () => {
  /** A closed line drawn by hand: about round, with waves. */
  const drawn = (next: () => number, count: number, size: number): DrawingViewPoint[] => {
    const waves = Array.from({ length: 5 }, (_, i) => [next() * 0.12, next() * 7, i + 2] as const);
    return Array.from({ length: count }, (_, i) => {
      const a = (i / count) * 2 * Math.PI, r = size * waves.reduce((sum, [much, from, often]) => sum + much * Math.sin(often * a + from), 1);
      return { u: r * Math.cos(a) + 40, v: r * Math.sin(a) - 7 };
    });
  };

  it("has few corners, all of them drawn ones, and lies within 0.3 mm of the line on paper", () => {
    const next = random(17);
    for (let i = 0; i < 60; i++) {
      const factor = [0.05, 0.2, 1, 5][i % 4]!, line = drawn(next, 50 + Math.floor(next() * 900), 25 / factor), result = outlineOf(line, factor);
      if ("issue" in result) throw new Error(result.issue);
      expect(result.outline.length).toBeLessThanOrEqual(60);
      expect(outlineIssue(result.outline)).toBeNull();
      expect(result.outline.every((p) => line.some((q) => q.u === p.u && q.v === p.v))).toBe(true);
      // Only a line that needs all the corners there are may be left further.
      expect(result.outline.length === 60 || Math.max(...line.map((p) => off(p, result.outline))) * factor <= 0.3 + 1e-9).toBe(true);
    }
  });

  it("points put down one by one stay as they are, a point twice and the first one again at the end do not count", () => {
    expect(outlineOf([...square(0, 0), { u: 0, v: 0 }], 1)).toEqual({ outline: square(0, 0) });
    expect(outlineOf(points([0, 0], [0, 0], [10, 0], [10, 10], [10, 10]), 1)).toEqual({ outline: points([0, 0], [10, 0], [10, 10]) });
    // A corner in the middle of a straight line is none.
    expect(outlineOf(points([0, 0], [5, 0], [10, 0], [10, 10]), 1)).toEqual({ outline: points([0, 0], [10, 0], [10, 10]) });
  });

  it("is never more than 60 corners, however ragged the line", () => {
    const next = random(2);
    for (let i = 0; i < 20; i++) {
      const line = Array.from({ length: 1500 }, (_, k) => {
        const a = (k / 1500) * 2 * Math.PI, r = 100 + (k % 2 ? 1 : -1) * next() * 5;
        return { u: r * Math.cos(a), v: r * Math.sin(a) };
      });
      const result = outlineOf(line, 1);
      if ("issue" in result) throw new Error(result.issue);
      expect([result.outline.length >= 3 && result.outline.length <= 60, outlineIssue(result.outline)]).toEqual([true, null]);
    }
  });

  it("says when it crosses itself or encloses nothing", () => {
    expect(outlineOf(points([0, 0], [10, 10], [10, 0], [0, 10]), 1)).toEqual({ issue: "crosses" });
    for (const flat of [[], points([1, 1]), points([0, 0], [10, 0]), points([0, 0], [5, 5], [10, 10])]) expect(outlineOf(flat, 1)).toEqual({ issue: "flat" });
    // Two loops, as when the pen runs over the beginning again on its way.
    const eight = Array.from({ length: 200 }, (_, i) => ({ u: 50 * Math.sin((i / 200) * 2 * Math.PI), v: 30 * Math.sin((i / 200) * 4 * Math.PI) }));
    expect(outlineOf(eight, 1)).toEqual({ issue: "crosses" });
  });

  it("keeps a narrow slot open that fewer corners would close", () => {
    // Two prongs with a slot between them that is narrower than the outline may leave the line, and winds.
    for (const gap of [0.05, 0.15]) for (const wide of [0.28, 0.4, 0.8]) for (const from of [0, 0.5, 3]) {
      const bend = (n: number): number => wide * Math.sin((n / 40) * Math.PI * 3 + from);
      const left = Array.from({ length: 40 }, (_, i) => ({ u: 10 + bend(i + 1), v: i + 1 })), side = Array.from({ length: 40 }, (_, i) => ({ u: 10 + gap + bend(i + 0.5), v: i + 0.5 }));
      const line = [...points([0, 45], [0, -5], [30, -5], [30, 45]), ...side.toReversed(), ...left], result = outlineOf(line, 1);
      expect(outlineIssue(line)).toBeNull();
      expect("outline" in result && outlineIssue(result.outline)).toBeNull();
    }
  });
});

describe("two outlines", () => {
  it("overlap, touch, lie in each other or beside each other", () => {
    const a = square(0, 0);
    for (const b of [square(5, 5), square(10, 0), square(10, 10), square(2, 2, 3), square(-5, -5, 30), a]) expect([outlinesMeet(a, b), outlinesMeet(b, a)]).toEqual([true, true]);
    for (const b of [square(10.001, 0), square(-20, 3), square(0, 11)]) expect([outlinesMeet(a, b), outlinesMeet(b, a)]).toEqual([false, false]);
    // In the mouth of the other one, but not in it.
    const horseshoe = points([0, 0], [30, 0], [30, 30], [20, 30], [20, 10], [10, 10], [10, 30], [0, 30]);
    expect([outlinesMeet(horseshoe, square(12, 15, 5)), outlinesMeet(horseshoe, square(12, 5, 6))]).toEqual([false, true]);
  });
});

describe("a place that hangs on the part", () => {
  const front = basisOf("front");
  const hole = (x: number, y: number, z: number, axis = v(0, 0, 1)): DrawingShape => ({ kind: "cylinder", at: v(x, y, z), axis, radius: 4 });
  const free: DrawingBrokenOut = { outline: square(0, 0), depth: 5 };
  const held: DrawingBrokenOut = { outline: square(20, 30), depth: 7, hold: { anchor: edge, u: 2, v: 3 }, depthHold: edge };

  it("moves as a whole with what its first corner hangs on, and goes as deep as the hole lies", () => {
    const [first, second] = followBrokenOuts([free, held], front, [ok({ kind: "point", at: v(100, 0, 200) }), ok(hole(0, -12, 0))]);
    expect(first).toEqual({ brokenOut: free, outline: "ok", depth: "ok" });
    expect(second).toEqual({ brokenOut: { ...held, outline: square(102, 203), depth: 12 }, outline: "ok", depth: "ok" });
  });

  it("answers go to the held corners first and then to the held depths", () => {
    const list: DrawingBrokenOut[] = [{ ...free, depthHold: edge }, held, { ...free, hold: { anchor: edge, u: 0, v: 0 } }];
    const now = followBrokenOuts(list, front, [ok({ kind: "point", at: v(1, 0, 1) }), ok({ kind: "point", at: v(50, 0, 60) }), ok({ kind: "point", at: v(0, -31, 0) }), ok({ kind: "point", at: v(0, -32, 0) })]);
    expect(now.map(({ brokenOut: b }) => [b.outline[0], b.depth])).toEqual([[{ u: 0, v: 0 }, 31], [{ u: 3, v: 4 }, 32], [{ u: 50, v: 60 }, 5]]);
  });

  it("stays where it was when the reference is gone, not built or not answered yet, and says of which", () => {
    const cases: [DrawingAnchorResult | undefined, string][] = [[{ state: "lost" }, "lost"], [{ state: "split", pieces: ["a", "b"] }, "lost"], [ok({ kind: "other" }), "lost"], [{ state: "notBuilt" }, "unknown"], [undefined, "pending"]];
    const fine = ok({ kind: "point", at: v(18, -7, 27) });
    for (const [answer, state] of cases) {
      expect(followBrokenOuts([held], front, [answer, fine])).toEqual([{ brokenOut: held, outline: state, depth: "ok" }]);
      expect(followBrokenOuts([held], front, [fine, answer])).toEqual([{ brokenOut: held, outline: "ok", depth: state }]);
    }
  });

  it("the depth: a corner, the middle of an edge, the centre of a round one, a hole across the sight, a face seen straight on", () => {
    for (const side of SIDES) {
      const basis = basisOf(side), p = v(3, 5, 9), { w } = toView(basis, p), { right, towards } = basis;
      const beside = v(p.x + right.x * 8, p.y + right.y * 8, p.z + right.z * 8), deeper = v(p.x - towards.x * 4, p.y - towards.y * 4, p.z - towards.z * 4);
      expect(depthOn(basis, { kind: "point", at: p })).toBeCloseTo(w, 12);
      expect(depthOn(basis, { kind: "line", start: p, end: beside })).toBeCloseTo(w, 12);
      expect(depthOn(basis, { kind: "line", start: p, end: deeper })).toBeCloseTo(w - 2, 12);
      expect(depthOn(basis, { kind: "circle", center: p, axis: right, radius: 2 })).toBeCloseTo(w, 12);
      expect(depthOn(basis, { kind: "cylinder", at: p, axis: right, radius: 2 })).toBeCloseTo(w, 12);
      expect(depthOn(basis, { kind: "plane", at: p, normal: towards })).toBeCloseTo(w, 12);
      // A hole that runs along the sight and a face seen from its edge lie at no one depth.
      for (const shape of [{ kind: "cylinder", at: p, axis: towards, radius: 2 }, { kind: "plane", at: p, normal: right }, { kind: "range", low: 0, high: 1 }, { kind: "other" }] as DrawingShape[]) expect(depthOn(basis, shape)).toBeNull();
    }
  });
});

describe("before the engine is asked", () => {
  it("places that overlap and bottoms with nothing there are named", () => {
    const low = v(0, -50, 0), high = v(300, 10, 100), reach = sightReach("front", low, high);
    expect(reach).toEqual([-10, 50]);
    expect([sightReach("back", low, high), sightReach("top", low, high), sightReach("left", low, high)]).toEqual([[-50, 10], [0, 100], [-300, 0]]);
    const at = (depth: number, u = 0): DrawingBrokenOut => ({ outline: square(u, 0), depth });
    expect(brokenOutIssues([at(0), at(49, 20)], reach)).toEqual([]);
    expect(brokenOutIssues([at(0), at(1, 20), at(2, 5)], reach)).toEqual([{ index: 2, issue: "overlap" }]);
    // In front of everything, exactly at its front, exactly at its back, behind everything.
    expect(brokenOutIssues([at(60), at(50, 20), at(-10, 40), at(-11, 60)], reach).map((i) => [i.index, i.issue])).toEqual([0, 1, 2, 3].map((i) => [i, "noDepth"]));
    expect(brokenOutIssues([at(0), at(99, 5)], reach)).toEqual([{ index: 1, issue: "overlap" }, { index: 1, issue: "noDepth" }]);
  });

  it("asks for the view itself with its pockets, in every side", () => {
    for (const side of SIDES) {
      const request = brokenOutRequest(side, [{ outline: square(1, 2), depth: 4, depthHold: edge }, { outline: square(50, 2), depth: 3 }], [2]);
      expect(request).toMatchObject({ view: { ...VIEW_DIRECTIONS[side], hidden: true, smooth: true }, legs: [], pockets: [{ outline: square(1, 2), at: 4 }, { outline: square(50, 2), at: 3 }], whole: [2] });
      expect(commandProblems({ type: "drawing.section", id: 1, bodies: ["b1", "b2", "b3"], ...request })).toEqual([]);
      // What lies to the right in the picture lies further along.
      expect(toView(basisOf(side), request.along)).toMatchObject({ u: expect.closeTo(1, 12), v: expect.closeTo(0, 12) });
    }
    expect("whole" in brokenOutRequest("top", [{ outline: square(0, 0), depth: 1 }])).toBe(false);
  });
});

describe("places that open nothing", () => {
  const BOX = { minU: 0, minV: 0, maxU: 100, maxV: 50 };
  const sides = (entry: number, name = "f1"): WrittenLine[] => polygon([0, 0], [100, 0], [100, 50], [0, 50]).map((curve) => ({ curve, class: "sharp", entry, name }));
  const made = (outline: readonly DrawingViewPoint[], as: "cut" | "break", entry = 0): WrittenLine[] => polygon(...outline.map((p) => [p.u, p.v] as const)).map((curve) => ({ curve, class: as, entry, name: "f2" }));
  const answer = (...lines: WrittenLine[]): SectionLines => {
    const { message, payload } = writtenSection(BOX, lines, []);
    return readSection(message, payload);
  };
  const list: DrawingBrokenOut[] = [{ outline: square(10, 10), depth: 3 }, { outline: square(40, 10), depth: 3 }];

  it("are named, and those with a broken-off edge or a cut face are not", () => {
    expect(emptyBrokenOuts(list, answer(...sides(0)), 1)).toEqual([0, 1]);
    expect(emptyBrokenOuts(list, answer(...sides(0), ...made(list[0]!.outline, "break")), 1)).toEqual([1]);
    expect(emptyBrokenOuts(list, answer(...sides(0), ...made(square(43, 13, 2), "cut")), 1)).toEqual([0]);
    expect(emptyBrokenOuts(list, answer(...sides(0), { curve: { kind: "circle", center: { x: 45, y: 15 }, radius: 2 }, class: "cut", entry: 0, name: "f3" }), 1)).toEqual([0]);
  });

  it("are not named when the answer does not say it for certain", () => {
    const plain = answer(...sides(0));
    // A small body is gone altogether: one of the places was larger than it.
    expect(emptyBrokenOuts(list, plain, 2)).toEqual([]);
    expect(emptyBrokenOuts(list, { ...plain, leftOut: [{ entry: 1, reason: "mesh" }] }, 2)).toEqual([0, 1]);
    for (const reason of ["cutFailed", "failed"] as const) expect(emptyBrokenOuts(list, { ...plain, leftOut: [{ entry: 1, reason }] }, 2)).toEqual([]);
    expect(emptyBrokenOuts(list, { ...plain, trust: "none", lines: [] }, 1)).toEqual([]);
    expect(emptyBrokenOuts(list, { ...plain, trust: "doubtful", doubts: [{ reason: "lineLost", count: 1, entries: [0] }] }, 1)).toEqual([]);
  });
});
