// Curves cut at the circle of a detail and at the lines of a break: every kind of curve, at random and in the awkward positions. A piece ends on the border to 1e-6 mm, lies
// on the very same curve, nothing of the curve inside is missing and nothing outside is left.
import { describe, expect, it } from "vitest";
import { clipCurve, outsideBy, pointsAlong, type Region } from "../../../app/src/drawing/clip.ts";
import type { FlatCurve, FlatPoint, SplineCurve } from "../../../app/src/drawing/curves.ts";
import { PdfError } from "../../../app/src/drawing/pdf/syntax.ts";
import { KINDS, along, endsOf, lengthOf, random, randomCurve } from "./flat-curves.ts";

const circle = (x: number, y: number, radius: number): Region => ({ kind: "circle", center: { x, y }, radius });
const side = (axis: "x" | "y", at: number, keep: "below" | "above"): Region => ({ kind: "side", axis, at, keep });

/** The distance of a point from a line of points. */
function away(p: FlatPoint, points: readonly FlatPoint[]): number {
  let best = Infinity;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!, b = points[Math.min(i + 1, points.length - 1)]!, dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y));
  }
  return best;
}

/** What is wrong with the pieces of a curve; empty when they are right. */
function faults(curve: FlatCurve, region: Region, pieces: readonly FlatCurve[]): string[] {
  const out: string[] = [];
  const own = endsOf(curve);
  for (const piece of pieces) {
    if (piece !== curve && piece.kind !== (curve.kind === "circle" ? "arc" : curve.kind === "ellipse" ? "ellipseArc" : curve.kind)) out.push(`a ${curve.kind} became a ${piece.kind}`);
    if (piece !== curve && "center" in piece && "center" in curve && (piece.center !== curve.center || ("radius" in piece && "radius" in curve && piece.radius !== curve.radius))) out.push("another circle");
  }
  // Two pieces of one round line may meet where nothing is cut.
  const joints = pieces.flatMap(endsOf);
  for (const [i, p] of joints.entries()) {
    const isOwn = own.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 1e-9);
    const isJoint = joints.some((q, k) => k !== i && Math.hypot(p.x - q.x, p.y - q.y) < 1e-9);
    if (!isOwn && !isJoint && Math.abs(outsideBy(region, p)) > 1e-6) out.push(`an end is ${outsideBy(region, p)} beside the border`);
  }
  const lines = pieces.map((p) => along(p, 500));
  const outside = Math.max(-Infinity, ...lines.flat().map((p) => outsideBy(region, p)));
  if (outside > 1e-6) out.push(`${outside} mm outside`);
  const whole = along(curve, 500);
  for (const p of whole.filter((_, i) => i % 2 === 0)) {
    const d = lines.length ? Math.min(...lines.map((l) => away(p, l))) : Infinity;
    if (outsideBy(region, p) < -1e-5 && d > 0.05) out.push(`a place inside is missing, ${d} mm from the next piece`);
  }
  // Between two points of a sharp bend the straight way is a poor measure, so what looks wrong is held against more of them.
  const off = lines.flat().filter((p, i) => i % 40 === 0 && away(p, whole) > 0.05);
  const finer = off.length ? along(curve, 20_000) : [];
  const bent = Math.max(0, ...off.map((p) => away(p, finer)));
  if (bent > 0.05) out.push(`a piece leaves the curve by ${bent} mm`);
  return [...new Set(out)];
}

describe("random curves", () => {
  it.each(KINDS)("%s: cut exactly at circle and break, nothing lost and nothing left over", (kind) => {
    const next = random(kind.length * 7919 + kind.charCodeAt(0));
    let cut = 0, several = 0;
    for (let i = 0; i < 100; i++) {
      const curve = randomCurve(kind, next);
      const at = () => next() * 120 - 60;
      const regions = [circle(at(), at(), 3 + next() * 80), side(next() < 0.5 ? "x" : "y", at(), next() < 0.5 ? "below" : "above")];
      for (const region of regions) {
        const pieces = clipCurve(curve, region);
        if (pieces.length > 0 && pieces[0] !== curve) cut++;
        if (pieces.length > 1) several++;
        expect({ curve, region, faults: faults(curve, region, pieces) }).toEqual({ curve, region, faults: [] });
      }
    }
    // The run means something only when many of them were really cut.
    expect(cut).toBeGreaterThan(50);
    expect(several).toBeGreaterThan(kind === "line" || kind === "circle" ? -1 : 1);
  });

  it("the two sides of a cut together are as long as the curve", () => {
    const next = random(5);
    for (let i = 0; i < 80; i++) {
      const curve = randomCurve(KINDS[i % KINDS.length]!, next), at = next() * 60 - 30;
      const both = [...clipCurve(curve, side("x", at, "below")), ...clipCurve(curve, side("x", at, "above"))];
      const sum = both.reduce((n, c) => n + lengthOf(along(c, 4000)), 0), whole = lengthOf(along(curve, 8000));
      expect({ curve, same: Math.abs(sum - whole) / whole < 1e-3 }).toEqual({ curve, same: true });
    }
  });
});

describe("awkward positions", () => {
  const line = (x1: number, y1: number, x2: number, y2: number): FlatCurve => ({ kind: "line", start: { x: x1, y: y1 }, end: { x: x2, y: y2 } });
  const round = (x: number, y: number, radius: number): FlatCurve => ({ kind: "circle", center: { x, y }, radius });

  it("gives back the very same curve when all of it is inside, and nothing when none is", () => {
    const next = random(77);
    for (const kind of KINDS) {
      const curve = randomCurve(kind, next);
      expect(clipCurve(curve, circle(0, 0, 1000))[0]).toBe(curve);
      expect(clipCurve(curve, circle(5000, 0, 10))).toEqual([]);
      expect(clipCurve(curve, side("y", 1000, "above"))).toEqual([]);
    }
    expect(clipCurve({ kind: "point", at: { x: 1, y: 0 } }, circle(0, 0, 1))).toHaveLength(1);
    expect(clipCurve({ kind: "point", at: { x: 1.1, y: 0 } }, circle(0, 0, 1))).toEqual([]);
  });

  it("touching the border cuts nothing", () => {
    // A circle that touches from inside, one from outside, a line along the circle, a line on the break itself.
    expect(clipCurve(round(5, 0, 5), circle(0, 0, 10))).toEqual([round(5, 0, 5)]);
    expect(clipCurve(round(15, 0, 5), circle(0, 0, 10))).toEqual([]);
    expect(clipCurve(line(-20, 10, 20, 10), circle(0, 0, 10))).toEqual([]);
    expect(clipCurve(line(5, 0, 5, 9), side("x", 5, "below"))).toEqual([line(5, 0, 5, 9)]);
    // The circle of the detail drawn around a hole of its own size.
    expect(clipCurve(round(0, 0, 10), circle(0, 0, 10))).toEqual([round(0, 0, 10)]);
    const ellipse: FlatCurve = { kind: "ellipse", center: { x: 0, y: 0 }, major: { x: 0.6, y: 0.8 }, longRadius: 10, shortRadius: 4 };
    expect(clipCurve(ellipse, circle(0, 0, 10))).toEqual([ellipse]);
    expect(clipCurve(ellipse, circle(0, 0, 4)).length).toBe(0);
  });

  it("a line that begins or ends on the border or in a corner of it", () => {
    expect(clipCurve(line(10, 0, 0, 0), circle(0, 0, 10))).toEqual([line(10, 0, 0, 0)]);
    expect(clipCurve(line(10, 0, 20, 0), circle(0, 0, 10))).toEqual([]);
    expect(clipCurve(line(0, 0, 20, 0), side("x", 0, "below"))).toEqual([]);
    expect(clipCurve(line(-5, 0, 20, 0), side("x", 0, "below"))).toEqual([line(-5, 0, 0, 0)]);
  });

  it("a circle of which only a sliver is cut off stays round: two halves, never an arc that looks like a point", () => {
    const whole = round(0, 0, 10), pieces = clipCurve(whole, side("x", 10 - 1e-6, "below"));
    expect(pieces).toHaveLength(2);
    expect(faults(whole, side("x", 10 - 1e-6, "below"), pieces)).toEqual([]);
    expect(pieces.reduce((n, c) => n + lengthOf(along(c, 4000)), 0)).toBeCloseTo(20 * Math.PI, 1);
  });

  it("very large round lines that are almost straight at the border end on it all the same", () => {
    for (const radius of [1e3, 1e5, 1e6]) {
      const arc: FlatCurve = { kind: "arc", center: { x: 0, y: -radius }, radius, start: { x: Math.sin(200 / radius) * radius, y: Math.cos(200 / radius) * radius - radius }, end: { x: -Math.sin(200 / radius) * radius, y: Math.cos(200 / radius) * radius - radius } };
      const ellipse: FlatCurve = { kind: "ellipse", center: { x: 0, y: -radius }, major: { x: 1, y: 0 }, longRadius: 2 * radius, shortRadius: radius };
      for (const curve of [arc, ellipse]) for (const region of [circle(3, 1, 8), side("x", 12, "below")]) {
        const pieces = clipCurve(curve, region), border = pieces.flatMap(endsOf).filter((p) => !endsOf(curve).includes(p));
        expect(border.length).toBeGreaterThan(0);
        expect(Math.max(...border.map((p) => Math.abs(outsideBy(region, p))))).toBeLessThan(1e-6);
      }
    }
  });

  it("a spline that crosses the border many times keeps every piece, also around its beginning", () => {
    const poles = Array.from({ length: 24 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 12) * (i % 2 ? 6 : 14), y: Math.sin((i * Math.PI) / 12) * (i % 2 ? 6 : 14) }));
    const star: SplineCurve = { kind: "spline", degree: 2, periodic: true, poles, weights: poles.map(() => 1), knots: Array.from({ length: 25 }, (_, i) => i), multiplicities: Array.from({ length: 25 }, () => 1) };
    const pieces = clipCurve(star, circle(0, 0, 10));
    expect(pieces).toHaveLength(12);
    expect(faults(star, circle(0, 0, 10), pieces)).toEqual([]);
  });

  it("a spline whose numbers do not belong together is refused, not drawn wrongly", () => {
    const broken: SplineCurve = { kind: "spline", degree: 3, periodic: false, poles: [{ x: -5, y: 0 }, { x: 50, y: 0 }], weights: [1, 1], knots: [0, 1], multiplicities: [4, 4] };
    expect(() => clipCurve(broken, circle(0, 0, 10))).toThrow(PdfError);
    expect(() => pointsAlong(broken, 0.1)).toThrow(PdfError);
  });
});

it("points along a curve stay as near to it as asked, and begin and end where it does", () => {
  const next = random(31);
  for (let i = 0; i < 80; i++) {
    const curve = randomCurve(KINDS[i % KINDS.length]!, next), points = pointsAlong(curve, 0.05), exact = along(curve, 600);
    expect({ curve, near: Math.max(...exact.map((p) => away(p, points))) < 0.0501 }).toEqual({ curve, near: true });
    expect(Math.hypot(points[0]!.x - exact[0]!.x, points[0]!.y - exact[0]!.y)).toBeLessThan(1e-9);
    expect(Math.hypot(points.at(-1)!.x - exact.at(-1)!.x, points.at(-1)!.y - exact.at(-1)!.y)).toBeLessThan(1e-9);
  }
});
