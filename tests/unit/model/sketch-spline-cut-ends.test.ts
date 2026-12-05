// The mark "cut" on an end of a fit point spline (model/sketch-shapes/spline.ts, endMarks): the end of a cut spline has no natural end condition for good,
// whereas "free" comes and goes with the tangent that holds the end. The normaliser keeps what is cut, takes "free" away when no tangent holds the end,
// lets a copy follow the marks of its source, and frees the end that an elliptical arc holds tangent too. Pure: no editor, no engine.
import { describe, expect, it } from "vitest";
import type { SketchData, SketchSpline } from "../../../app/src/document/types.ts";
import { normalizeSketch } from "../../../app/src/model/sketch-normalize.ts";
import { shapeNormalizers } from "../../../app/src/model/sketch-shape-registry.ts";
import { endMarks, freeEnds } from "../../../app/src/model/sketch-shapes/spline.ts";
import { chordKnots, fitMults, interpolateNatural, evaluateSpline } from "../../../app/src/model/spline-math.ts";

const FIT = [{ x: 0, y: 0 }, { x: 10, y: 8 }, { x: 20, y: -4 }, { x: 30, y: 6 }, { x: 40, y: 0 }];

/** A fit point spline n1 through FIT with natural poles (ends p1 and p5), and a line l1 from p5 away from it. */
function base(extra: Partial<SketchSpline> = {}, more: Partial<SketchData> = {}): SketchData {
  const knots = chordKnots(FIT);
  const poles = interpolateNatural(FIT, knots);
  const ids = ["p1", "q2", "q3", "q4", "q5", "q6", "p5"];
  const fitIds = ["p1", "p2", "p3", "p4", "p5"];
  return {
    points: [
      ...poles.map((p, i) => ({ id: ids[i]!, x: p.x, y: p.y })).filter((p) => p.id !== "p1" && p.id !== "p5"),
      ...FIT.map((p, i) => ({ id: `p${i + 1}`, x: p.x, y: p.y })),
      { id: "e", x: 60, y: 0 },
    ],
    lines: [{ id: "l1", p1: "p5", p2: "e", construction: false }],
    circles: [],
    splines: [{ id: "n1", degree: 3, poles: ids, knots, mults: fitMults(5), fit: fitIds.map((point, knot) => ({ point, knot })), construction: false, ...extra }],
    constraints: [],
    ...more,
  };
}
const spline = (s: SketchData, id = "n1") => s.splines!.find((n) => n.id === id)!;
const normal = (s: SketchData) => normalizeSketch(s, shapeNormalizers);

describe("a cut end", () => {
  it("stays cut when nothing holds it, and the same sketch comes back", () => {
    const sk = base({ startTangent: "cut" });
    expect(normal(sk)).toBe(sk);
    expect(endMarks(sk).get("n1")).toEqual({ start: "cut", end: undefined });
  });

  it("a mark free that no tangent holds goes (the end is natural again), a cut end beside it stays", () => {
    const n = normal(base({ startTangent: "cut", endTangent: "free" }));
    expect(spline(n)).toMatchObject({ startTangent: "cut" });
    expect(spline(n).endTangent).toBeUndefined();
    expect("endTangent" in spline(n)).toBe(false);
  });

  it("stays cut while a tangent holds it, and when the tangent goes", () => {
    const held = base({ endTangent: "cut" }, { constraints: [{ id: "k1", kind: "tangent", refs: ["n1", "l1"] }] });
    expect(spline(normal(held)).endTangent).toBe("cut");
    const released = { ...held, constraints: [] };
    expect(spline(normal(released)).endTangent).toBe("cut");
  });

  it("an end held tangent is free, and natural when the tangent is gone (the behaviour of a spline that was never cut)", () => {
    const held = base({}, { constraints: [{ id: "k1", kind: "tangent", refs: ["n1", "l1"] }] });
    const n = normal(held);
    expect(spline(n).endTangent).toBe("free");
    expect(freeEnds(n).get("n1")).toEqual({ start: false, end: true });
    expect("endTangent" in spline(normal({ ...n, constraints: [] }))).toBe(false);
  });

  it("is free for the engine as well as a tangent end: freeEnds says so", () => {
    expect(freeEnds(base({ startTangent: "cut" })).get("n1")).toEqual({ start: true, end: false });
  });

  it("a control point spline, an open spline without fit points and a closed spline carry no mark", () => {
    const control = base({ startTangent: "cut" });
    const { fit: _fit, ...rest } = spline(control);
    control.splines = [{ ...rest, startTangent: "cut" }];
    expect("startTangent" in spline(normal(control))).toBe(false);
    const closed = base({ startTangent: "cut", periodic: true });
    expect("startTangent" in spline(normal(closed))).toBe(false);
  });

  it("an elliptical arc that is tangent at the end of the spline frees the end, like an arc does", () => {
    const sk = base(
      {},
      {
        points: [...base().points, { id: "ec", x: 60, y: 10 }, { id: "em", x: 80, y: 10 }, { id: "en", x: 60, y: 20 }],
        ellipseArcs: [{ id: "u1", center: "ec", majorEnd: "em", minorEnd: "en", start: "p5", end: "e", construction: false }],
        constraints: [{ id: "k1", kind: "tangent", refs: ["n1", "u1"] }],
      },
    );
    expect(spline(normal(sk)).endTangent).toBe("free");
  });
});

describe("a copy follows the marks of its source", () => {
  /** n1 (the source) and n2, the same spline 100 mm to the left, tied by a mirror line or as a copy of a pattern. */
  function withCopy(how: "mirror" | "pattern", extra: Partial<SketchSpline> = {}): SketchData {
    const sk = base(extra);
    const source = spline(sk);
    const ids = source.poles.map((id) => `${id}x`);
    const fitIds = source.fit!.map((f) => `${f.point}x`);
    const at = (id: string) => sk.points.find((p) => p.id === id)!;
    const moved = [...new Set([...source.poles, ...source.fit!.map((f) => f.point)])].map((id) => ({ id: `${id}x`, x: at(id).x - 100, y: at(id).y }));
    const copy: SketchSpline = { ...source, id: "n2", poles: ids, fit: fitIds.map((point, knot) => ({ point, knot })) };
    delete (copy as { startTangent?: unknown }).startTangent;
    delete (copy as { endTangent?: unknown }).endTangent;
    const out: SketchData = { ...sk, points: [...sk.points, ...moved], splines: [source, copy] };
    if (how === "mirror") {
      out.points = [...out.points, { id: "ma", x: -50, y: -50 }, { id: "mb", x: -50, y: 50 }];
      out.lines = [...out.lines, { id: "lm", p1: "ma", p2: "mb", construction: true }];
      out.constraints = [{ id: "k2", kind: "symmetric", refs: ["n1", "n2", "lm"] }];
    } else {
      out.patterns = [{ id: "m1", kind: "rectangular", sources: ["n1"], count1: 2, direction1: { value: 180, unit: "deg" }, spacing1: { value: 100, unit: "mm" }, instances: [{ index: [1], copies: ["n2"] }] }];
    }
    return out;
  }

  it.each(["mirror", "pattern"] as const)("a %s copy of a spline with a cut start is cut at the start, nothing holds it itself", (how) => {
    const n = normal(withCopy(how, { startTangent: "cut" }));
    expect(spline(n, "n1")).toMatchObject({ startTangent: "cut" });
    expect(spline(n, "n2")).toMatchObject({ startTangent: "cut" });
    expect(spline(n, "n2").endTangent).toBeUndefined();
    expect(normal(n)).toBe(n);
  });

  it.each(["mirror", "pattern"] as const)("a %s copy that is cut itself but whose source is natural is natural again", (how) => {
    const sk = withCopy(how);
    sk.splines = sk.splines!.map((n) => (n.id === "n2" ? { ...n, startTangent: "cut" as const } : n));
    expect("startTangent" in spline(normal(sk), "n2")).toBe(false);
  });
});

describe("the pole next to a cut end is kept where it is when the others are laid again", () => {
  it("a cut end keeps its second pole, the natural end does not", () => {
    const sk = base({ startTangent: "cut" });
    // The middle pole is moved: the spline no longer passes through its fit points and is re-interpolated, with the second pole of the cut end held.
    const stale: SketchData = { ...sk, points: sk.points.map((p) => (p.id === "q4" ? { ...p, y: p.y + 5 } : p)) };
    const n = normal(stale);
    const at = (s: SketchData, id: string) => s.points.find((p) => p.id === id)!;
    expect(at(n, "q2")).toEqual(at(stale, "q2"));
    // The end that is natural has a zero second derivative again, the cut end is not forced to have one.
    const done = spline(n);
    const poles = done.poles.map((id) => at(n, id));
    const [, , atEnd] = evaluateSpline({ degree: 3, poles, knots: done.knots, mults: done.mults }, done.knots[done.knots.length - 1]!, 2);
    expect(Math.hypot(atEnd!.x, atEnd!.y)).toBeLessThan(1e-9);
  });
});
