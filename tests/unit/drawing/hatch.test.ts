// The hatching of cut faces: every place of every line is there exactly where the face is, with holes, touching parts, parts that stay whole, narrow and tiny faces, borders
// with a gap, in a detail and in a shortened view; and a body has the same lines wherever it is cut.
import { describe, expect, it } from "vitest";
import type { FlatArea, FlatCurve } from "../../../app/src/drawing/curves.ts";
import { paperView, type PaperView, type Segment } from "../../../app/src/drawing/dimension.ts";
import { FILLED_BELOW, HATCH_WIDTH, hatchAreas, hatchPattern, hatchRoom, type HatchPattern, unhatchedToSay } from "../../../app/src/drawing/hatch.ts";
import { breakOf, shortenedPapers, stretchesOf } from "../../../app/src/drawing/shorten.ts";
import { engineMessageProblems } from "../engine/helpers/schema.ts";
import { polygon, cornerAnswer, cornerSection } from "./section-answers.ts";

const BOX = { minU: -100, minV: -100, maxU: 100, maxV: 100 };
const paper = (factor = 1, x = 30, y = 40): PaperView => paperView(BOX, x, y, factor);
const circle = (x: number, y: number, radius: number): FlatCurve => ({ kind: "circle", center: { x, y }, radius });
const area = (entry: number, ...border: FlatCurve[]): FlatArea => ({ entry, border });
const steady = (entry: number): HatchPattern => hatchPattern(entry);

const place = (view: PaperView, s: Segment) => s.map((p) => ({ x: (p.x - view.at(0, 0).x) / view.factor, y: (view.at(0, 0).y - p.y) / view.factor }));

/**
 * Walks along every line of the pattern over the whole picture and holds each place against `is`, which says whether there is something to hatch there: true, false, or
 * undefined too near to a border to say. The faults found, as sentences.
 */
function compare(lines: readonly Segment[], view: PaperView, pattern: HatchPattern, is: (x: number, y: number) => boolean | undefined): string[] {
  const a = (pattern.angle * Math.PI) / 180, d = { x: Math.cos(a), y: Math.sin(a) }, n = { x: -d.y, y: d.x };
  const own = new Map<number, [number, number][]>();
  for (const s of lines) {
    const [p, q] = place(view, s) as [{ x: number; y: number }, { x: number; y: number }];
    // Lines are counted downwards on the paper.
    const row = -((p.x * n.x + p.y * n.y) * view.factor) / pattern.spacing - pattern.shift;
    if (Math.abs(row - Math.round(row)) > 1e-6) return [`a line lies beside the pattern: ${row}`];
    const [t, u] = [p.x * d.x + p.y * d.y, q.x * d.x + q.y * d.y];
    own.set(Math.round(row), [...(own.get(Math.round(row)) ?? []), [Math.min(t, u), Math.max(t, u)]]);
  }
  const out = new Set<string>();
  const most = Math.ceil((150 * view.factor) / pattern.spacing);
  for (let row = -most; row <= most; row++) {
    const across = (-(row + pattern.shift) * pattern.spacing) / view.factor;
    for (let t = -150; t <= 150; t += 0.13) {
      const x = d.x * t + n.x * across, y = d.y * t + n.y * across, wanted = is(x, y);
      const drawn = (own.get(row) ?? []).some(([from, to]) => t >= from && t <= to);
      if (wanted !== undefined && wanted !== drawn) out.add(`${wanted ? "a gap" : "a line outside"} near ${x.toFixed(0)}, ${y.toFixed(0)}`);
    }
  }
  return [...out].slice(0, 5);
}

const inBox = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => Math.min(x - x0, x1 - x, y - y0, y1 - y);
const inRound = (x: number, y: number, cx: number, cy: number, r: number) => r - Math.hypot(x - cx, y - cy);
/** Inside by more than a hundredth, outside by more, or not to say. */
const sure = (depth: number): boolean | undefined => (Math.abs(depth) < 0.02 ? undefined : depth > 0);

describe("a face is hatched without a gap and nothing beside it", () => {
  const plate = polygon([-80, -50], [70, -50], [70, 60], [-80, 60]);
  it.each([0, 1, 2, 3, 5, 21])("a plate with round, slanted and touching holes, body %i", (entry) => {
    const holes = [circle(-40, 0, 20), circle(0.5, 20, 20.5), circle(50, -30, 0.7)];
    const { hatchings, failed } = hatchAreas([area(entry, ...plate, ...holes)], [], paper(), steady);
    expect(failed).toEqual([]);
    const depth = (x: number, y: number) => Math.min(inBox(x, y, -80, -50, 70, 60), -inRound(x, y, -40, 0, 20), -inRound(x, y, 0.5, 20, 20.5), -inRound(x, y, 50, -30, 0.7));
    expect(compare(hatchings[0]!.lines, paper(), hatchPattern(entry), (x, y) => sure(depth(x, y)))).toEqual([]);
  });

  it("an island in a hole is hatched again", () => {
    const { hatchings } = hatchAreas([area(0, circle(0, 0, 90), circle(0, 0, 60), circle(0, 0, 30))], [], paper(), steady);
    const is = (x: number, y: number) => {
      const r = Math.hypot(x, y);
      return [90, 60, 30].some((n) => Math.abs(r - n) < 0.02) ? undefined : (r < 90 && r > 60) || r < 30;
    };
    expect(compare(hatchings[0]!.lines, paper(), hatchPattern(0), is)).toEqual([]);
  });

  it("a border of splines and elliptical arcs", () => {
    // A quarter circle of radius 60 as a rational spline, closed by two lines; and half an ellipse closed by its long axis.
    const w = Math.SQRT1_2;
    const quarter: FlatCurve = { kind: "spline", degree: 2, periodic: false, poles: [{ x: 60, y: 0 }, { x: 60, y: 60 }, { x: 0, y: 60 }], weights: [1, w, 1], knots: [0, 1], multiplicities: [3, 3] };
    const lines = polygon([0, 60], [0, 0], [60, 0]).slice(0, 2);
    const half: FlatCurve = { kind: "ellipseArc", center: { x: -10, y: -20 }, major: { x: 1, y: 0 }, longRadius: 70, shortRadius: 40, start: { x: -80, y: -20 }, end: { x: 60, y: -20 } };
    const { hatchings } = hatchAreas([area(0, quarter, ...lines), area(1, half, ...polygon([60, -20], [-80, -20]).slice(0, 1))], [], paper(), steady);
    expect(compare(hatchings[0]!.lines, paper(), hatchPattern(0), (x, y) => sure(Math.min(x, y, inRound(x, y, 0, 0, 60))))).toEqual([]);
    const e = (x: number, y: number) => (1 - Math.hypot((x + 10) / 70, (y + 20) / 40)) * 40;
    expect(compare(hatchings[1]!.lines, paper(), hatchPattern(1), (x, y) => sure(Math.min(-20 - y, e(x, y))))).toEqual([]);
  });

  it("lines through corners and along edges of the face", () => {
    // The pattern of 45° runs exactly through all four corners of this diamond, and along two sides of the square turned to it.
    const s = 3 * Math.SQRT2;
    for (const corners of [[[-8 * s, 0], [0, -8 * s], [8 * s, 0], [0, 8 * s]], [[0, 0], [10 * s, 0], [10 * s, 10 * s], [0, 10 * s]]] as [number, number][][]) {
      const { hatchings, failed } = hatchAreas([area(0, ...polygon(...corners))], [], paper(), steady);
      expect(failed).toEqual([]);
      const depth = (x: number, y: number) => Math.min(...corners.map(([x0, y0], i) => {
        const [x1, y1] = corners[(i + 1) % 4]!;
        return ((x1 - x0) * (y - y0) - (y1 - y0) * (x - x0)) / Math.hypot(x1 - x0, y1 - y0);
      }));
      expect(compare(hatchings[0]!.lines, paper(), hatchPattern(0), (x, y) => sure(depth(x, y)))).toEqual([]);
    }
  });

  it("a border with a gap no eye would see is hatched all the same, one that does not close is told", () => {
    const [a, b, c, d] = polygon([-50, -50], [50, -50], [50, 50], [-50, 50]) as [FlatCurve, FlatCurve, FlatCurve, FlatCurve];
    // Every corner open by 0.001 mm, just where lines of the pattern run through.
    const short = [a, b, c, d].map((l) => (l.kind === "line" ? { ...l, end: { x: l.end.x + (l.start.x - l.end.x) * 1e-5, y: l.end.y + (l.start.y - l.end.y) * 1e-5 } } : l));
    for (let shift = 0; shift < 1; shift += 0.01) {
      const pattern = { angle: 45, spacing: 3, shift };
      const { hatchings, failed } = hatchAreas([area(0, ...short)], [], paper(), () => pattern);
      expect(failed).toEqual([]);
      expect(compare(hatchings[0]!.lines, paper(), pattern, (x, y) => sure(inBox(x, y, -50, -50, 50, 50)))).toEqual([]);
    }
    // One corner open by a fifth of a millimetre: the line that runs through it takes its place from the one beside it.
    const wide = hatchAreas([area(0, a, b, c, { ...d, end: { x: -50, y: -49.8 } } as FlatCurve)], [], paper(), () => ({ angle: 135, spacing: 3, shift: 0 }));
    expect(wide.failed).toEqual([]);
    expect(compare(wide.hatchings[0]!.lines, paper(), { angle: 135, spacing: 3, shift: 0 }, (x, y) => sure(inBox(x, y, -50, -50, 50, 50)))).toEqual([]);
    const open = hatchAreas([area(4, a, b, c)], [], paper(), steady);
    expect(open.failed).toEqual([4]);
  });
});

describe("the parts of a section", () => {
  it("the answer written by hand has the form of the protocol", () => {
    expect(engineMessageProblems(cornerAnswer().message)).toEqual([]);
  });

  it("touching parts keep their own lines up to the joint, and a dowel that stays whole hides them", () => {
    const { areas, covers } = cornerSection();
    const box = { minU: 0, minV: 0, maxU: 219, maxV: 160 }, view = paperView(box, 0, 0, 0.5);
    const { hatchings, failed } = hatchAreas(areas, covers, view, steady);
    expect(failed).toEqual([]);
    const dowel = (x: number, y: number) => inBox(x, y, 7, 5.5, 37, 13.5), air = (x: number, y: number) => inBox(x, y, 7, 5.5, 39, 13.5);
    const is = [(x: number, y: number) => sure(Math.min(inBox(x, y, 0, 0, 19, 160), -dowel(x, y))), (x: number, y: number) => sure(Math.min(inBox(x, y, 19, 0, 219, 19), -air(x, y)))];
    hatchings.forEach((h, i) => expect(compare(h.lines, view, hatchPattern(i), is[i]!)).toEqual([]));
    expect(hatchPattern(0).angle).not.toBe(hatchPattern(1).angle);
    // Without the shadow the lines run on under it only where the face itself does.
    const uncovered = hatchAreas([area(0, ...polygon([-50, -50], [50, -50], [50, 50], [-50, 50]))], [], paper(), steady).hatchings[0]!.lines.length;
    const covered = hatchAreas([area(0, ...polygon([-50, -50], [50, -50], [50, 50], [-50, 50]))], [area(1, circle(0, 0, 20)), area(2, circle(10, 0, 20))], paper(), steady).hatchings[0]!.lines;
    expect(covered.length).toBeGreaterThan(uncovered);
    expect(compare(covered, paper(), hatchPattern(0), (x, y) => sure(Math.min(inBox(x, y, -50, -50, 50, 50), -inRound(x, y, 0, 0, 20), -inRound(x, y, 10, 0, 20))))).toEqual([]);
  });

  it("the first twenty bodies all have different lines, and the ones after them others beside those", () => {
    const seen = Array.from({ length: 40 }, (_, i) => JSON.stringify(hatchPattern(i)));
    expect(new Set(seen).size).toBe(40);
    expect(Array.from({ length: 4 }, (_, i) => hatchPattern(i).angle)).toEqual([45, 135, 30, 60]);
    for (let i = 0; i < 40; i++) expect([hatchPattern(i).spacing >= 2, hatchPattern(i).spacing <= 4]).toEqual([true, true]);
  });

  it("a body has the same lines in every section, wherever the view stands on the sheet and whatever else is cut", () => {
    const square = area(1, ...polygon([-30, -30], [40, -30], [40, 20], [-30, 20]));
    const alone = hatchAreas([square], [], paper(1, 0, 0), steady).hatchings[0]!.lines;
    const other = hatchAreas([area(0, circle(-60, 0, 20)), square], [], paper(1, 117.3, 5.9), steady).hatchings[1]!.lines;
    const back = other.map((s) => s.map((p) => ({ x: p.x - 117.3, y: p.y - 5.9 })));
    expect(back).toHaveLength(alone.length);
    alone.forEach((s, i) => s.forEach((p, k) => expect(Math.hypot(p.x - back[i]![k]!.x, p.y - back[i]![k]!.y)).toBeLessThan(1e-9)));
  });
});

describe("narrow and small faces", () => {
  /** Whether every place of a face is under one of the lines that fill it. */
  const covered = (lines: readonly Segment[], x: number, y: number): boolean =>
    lines.some(([p, q]) => {
      const dx = q.x - p.x, dy = q.y - p.y, t = Math.min(1, Math.max(0, ((x - p.x) * dx + (y - p.y) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(p.x + t * dx - x, p.y + t * dy - y) <= HATCH_WIDTH / 2 + 1e-9;
    });

  it.each([
    ["a sheet", polygon([-60, 0], [60, 0], [60, 1.2], [-60, 1.2]), (x: number, y: number) => inBox(x, y, -60, 0, 60, 1.2)],
    ["a foil", polygon([-60, 0], [60, 0], [60, 0.1], [-60, 0.1]), (x: number, y: number) => inBox(x, y, -60, 0, 60, 0.1)],
    ["a thin tube", [circle(0, 0, 40), circle(0, 0, 39)], (x: number, y: number) => 0.5 - Math.abs(Math.hypot(x, y) - 39.5)],
  ] as const)("%s is filled without a gap", (_, border, depth) => {
    const { hatchings, failed } = hatchAreas([area(0, ...border)], [], paper(1, 0, 0), steady);
    expect([hatchings[0]!.filled, failed]).toEqual([true, []]);
    let holes = 0, seen = 0;
    for (let x = -60; x <= 60; x += 0.37)
      for (let y = -41; y <= 41; y += 0.043) {
        // The edge itself is drawn over the ends of the lines, half of its width to each side.
        if (depth(x, y) < 0.02) continue;
        seen++;
        const p = paper(1, 0, 0).at(x, y);
        if (!covered(hatchings[0]!.lines, p.x, p.y) && depth(x, y) > 0.2) holes++;
      }
    expect(seen).toBeGreaterThan(100);
    expect(holes).toBe(0);
  });

  it("the limit is the width on the paper, whatever the length, the form and the scale", () => {
    const filled = (border: readonly FlatCurve[], factor = 1) => hatchAreas([area(0, ...border)], [], paper(factor), steady).hatchings[0]!.filled;
    const strip = (width: number) => polygon([-60, 0], [60, 0], [60, width], [-60, width]);
    expect([filled(strip(FILLED_BELOW - 0.05)), filled(strip(FILLED_BELOW + 0.05))]).toEqual([true, false]);
    // An angle of the same thickness, and a slanted strip.
    const angle = (w: number) => polygon([0, 0], [50, 0], [50, w], [w, w], [w, 50], [0, 50]);
    expect([filled(angle(1.4)), filled(angle(1.65))]).toEqual([true, false]);
    const c = Math.cos(0.4), s = Math.sin(0.4), turned = (w: number) => polygon(...([[0, 0], [70, 0], [70, w], [0, w]] as const).map(([x, y]) => [x * c - y * s, x * s + y * c] as const));
    expect([filled(turned(1.45)), filled(turned(1.55))]).toEqual([true, false]);
    // 19 mm of wood are wide at 1 : 10 and narrow at 1 : 20.
    expect([filled(strip(19), 0.1), filled(strip(19), 0.05)]).toEqual([false, true]);
  });

  it("a face too small to be met by the pattern still gets two lines at its own angle", () => {
    for (const [x, y] of [[0.3, 0.3], [10.7, 3.1], [-22.2, 48.9]] as const) {
      const { hatchings } = hatchAreas([area(2, ...polygon([x, y], [x + 1.7, y], [x + 1.7, y + 1.7], [x, y + 1.7]))], [], paper(), () => ({ angle: 45, spacing: 4, shift: 0 }));
      expect(hatchings[0]!.filled).toBe(false);
      expect(hatchings[0]!.lines.length).toBeGreaterThanOrEqual(2);
      for (const [p, q] of hatchings[0]!.lines) expect(Math.abs((q.y - p.y) / (q.x - p.x) + 1)).toBeLessThan(1e-6);
    }
  });
});

describe("cut again", () => {
  const plate = area(0, ...polygon([-80, -50], [70, -50], [70, 60], [-80, 60]), circle(0, 0, 15));
  const depth = (x: number, y: number) => Math.min(inBox(x, y, -80, -50, 70, 60), -inRound(x, y, 0, 0, 15));

  it("at the circle of a detail, with the same distance on the paper and through the same places of the part", () => {
    const within = { u: 20, v: -10, radius: 33 }, view = paper(4, -300, 12);
    const { hatchings } = hatchAreas([plate], [], view, steady, { within });
    const is = (x: number, y: number) => sure(Math.min(depth(x, y), inRound(x, y, 20, -10, 33)));
    expect(compare(hatchings[0]!.lines, view, hatchPattern(0), is)).toEqual([]);
    for (const p of hatchings[0]!.lines.flatMap((s) => place(view, s))) expect(Math.hypot(p.x - 20, p.y + 10)).toBeLessThan(33 + 1e-6);
  });

  it.each(["horizontal", "vertical"] as const)("at a break, %s: the ends of the lines lie on the break lines, nothing between them", (axis) => {
    const b = breakOf({ axis, low: 60, high: 70 }, BOX, 1)!, { lines: view } = shortenedPapers(b, BOX, 10, 20, 1);
    const { hatchings } = hatchAreas([plate], [], view, steady, { stretches: stretchesOf(b) });
    const at = hatchings[0]!.lines.flatMap((s) => place(view, s)).map((p) => (axis === "horizontal" ? p.x : p.y));
    const [low, high] = [b.low, b.high - b.move];
    expect(at.filter((n) => n > low + 1e-9 && n < high - 1e-9)).toEqual([]);
    expect(at.filter((n) => Math.abs(n - low) < 1e-9).length).toBeGreaterThan(5);
    expect(at.filter((n) => Math.abs(n - high) < 1e-9).length).toBeGreaterThan(5);
    // Put back to where they belong on the part, the lines are those of the whole view without the middle.
    const o = view.at(0, 0), move = (p: { x: number; y: number }) => (axis === "horizontal" ? { x: p.x + (p.x - o.x > high - 1e-9 ? b.move : 0), y: p.y } : { x: p.x, y: p.y - (o.y - p.y > high - 1e-9 ? b.move : 0) });
    const whole = hatchings[0]!.lines.map((s): Segment => [move(s[0]), move(s[1])]);
    const is = (x: number, y: number) => {
      const n = axis === "horizontal" ? x : y;
      return sure(Math.min(depth(x, y), Math.max(b.low - n, n - b.high)));
    };
    expect(compare(whole, view, hatchPattern(0), is)).toEqual([]);
  });

  it("makes way for a text", () => {
    const box = { x: 100, y: 120, width: 12, height: 5 };
    const lines = hatchAreas([plate], [], paper(), steady, { clear: [box] }).hatchings[0]!.lines;
    const without = hatchAreas([plate], [], paper(), steady).hatchings[0]!.lines;
    expect(lines.length).toBeGreaterThan(without.length);
    const touches = lines.some(([p, q]) => Array.from({ length: 200 }, (_, i) => i / 199).some((t) => {
      const x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t;
      return x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height;
    }));
    expect(touches).toBe(false);
  });

  it("a part far larger than any paper is told, not calculated for ever", () => {
    const huge = area(3, ...polygon([-1e7, -1e7], [1e7, -1e7], [1e7, 1e7], [-1e7, 1e7]));
    const started = performance.now(), result = hatchAreas([huge], [], paper(1000), steady);
    expect(result).toEqual({ hatchings: [{ entry: 3, lines: [], filled: false }], failed: [3] });
    expect(performance.now() - started).toBeLessThan(1000);
    const spline: FlatCurve = { kind: "spline", degree: 3, periodic: false, poles: [{ x: 0, y: 0 }], weights: [1], knots: [0, 1], multiplicities: [4, 4] };
    expect(hatchAreas([area(6, spline)], [area(7, spline)], paper(), steady).failed).toEqual([6, 7]);
  });

  it("thousands of faces, each just small enough for itself, are not all hatched, and the ones left out are told", () => {
    const board = (entry: number, y: number) => area(entry, ...polygon([-50, y], [50, y], [50, y + 15], [-50, y + 15]));
    const started = performance.now(), { hatchings, failed } = hatchAreas(Array.from({ length: 5000 }, (_, i) => board(i, i * 20)), [], paper(100), steady);
    expect(performance.now() - started).toBeLessThan(5000);
    const lines = hatchings.map((h) => h.lines.length);
    expect(lines.reduce((a, b) => a + b)).toBeLessThan(400_000);
    // Every face is either hatched or told.
    expect(lines.flatMap((n, i) => (n === 0 ? [i] : []))).toEqual(failed);
    expect([failed.length > 4000, lines[0]! > 1000]).toEqual([true, true]);
  });

  it("one face with thousands of teeth, and round holes at a scale that makes thousands of points of each, are told as well", () => {
    // Every line of the pattern (45 degrees) runs through all teeth.
    const teeth = Array.from({ length: 4000 }, (_, i): [number, number][] => [[i * 0.01, i * 0.01 - 30], [i * 0.01 + 60, i * 0.01 + 30], [i * 0.01 + 60.004, i * 0.01 + 29.996], [i * 0.01 + 0.004, i * 0.01 - 30.004]]).flatMap((c) => polygon(...c));
    const holes = Array.from({ length: 3000 }, (_, i) => circle((i % 60) * 90, Math.floor(i / 60) * 90, 38));
    for (const [border, factor] of [[teeth, 100], [holes, 1000]] as const) {
      const started = performance.now(), { hatchings, failed } = hatchAreas([area(2, ...border)], [], paper(factor), () => ({ angle: 135, spacing: 2, shift: 0 }));
      expect([failed, hatchings[0]!.lines]).toEqual([[2], []]);
      expect(performance.now() - started).toBeLessThan(3000);
    }
  });

  it("the views of a sheet share the room", () => {
    const room = hatchRoom(), board = area(1, ...polygon([0, 0], [100, 0], [100, 18], [0, 18]));
    expect(hatchAreas([board], [], paper(), steady, { room }).failed).toEqual([]);
    expect(room.left).toBeLessThan(hatchRoom().left);
    room.left = 0;
    expect(hatchAreas([board], [], paper(), steady, { room }).failed).toEqual([1]);
  });

  it("covers count only where they lie over a face, so a large assembly with whole screws is hatched everywhere", () => {
    const boards = Array.from({ length: 300 }, (_, i) => area(i, ...polygon([-80, i * 20], [80, i * 20], [80, i * 20 + 18], [-80, i * 20 + 18])));
    const screws = Array.from({ length: 300 }, (_, i) => area(1000 + i, ...polygon([-3, i * 20 - 5], [3, i * 20 - 5], [3, i * 20 + 30], [-3, i * 20 + 30])));
    const { hatchings, failed } = hatchAreas(boards, screws, paper(), steady);
    expect(failed).toEqual([]);
    // Nothing of any board lies under a screw.
    expect(hatchings.every((h) => h.lines.length > 0 && h.lines.every((l) => place(paper(), l).every((p) => Math.abs(p.x) >= 3 - 1e-6) && place(paper(), l)[0]!.x * place(paper(), l)[1]!.x > 0))).toBe(true);
  });
});

describe("the notice about cut faces without hatching", () => {
  it("names a face that is empty in the detail alone, and nothing twice", () => {
    expect(unhatchedToSay([{ view: "v5", of: "v4", entries: [2] }])).toEqual([{ view: "v5", of: "v4", entries: [2] }]);
    expect(unhatchedToSay([{ view: "v4", entries: [1, 2] }, { view: "v5", of: "v4", entries: [2] }])).toEqual([{ view: "v4", entries: [1, 2] }]);
    expect(unhatchedToSay([{ view: "v5", of: "v4", entries: [1, 3] }, { view: "v4", entries: [1] }])).toEqual([{ view: "v5", of: "v4", entries: [3] }, { view: "v4", entries: [1] }]);
  });
});
