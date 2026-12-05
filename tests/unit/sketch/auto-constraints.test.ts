// Automatic constraints while a line is drawn (screens/sketch/auto-constraints.ts, snap.ts, draw/line.ts): the pixel limit at its edge, the same
// decision at every zoom, the order of preference (horizontal / vertical, tangent, perpendicular, parallel), the reference line, the tangent
// directions at the ends of the curves, and the line tool making the constraint with the line as one undo step.
import { describe, expect, it } from "vitest";
import { curveEndAt, directionCandidates, matchDirection, DIRECTION_TOLERANCE_PX } from "../../../app/src/screens/sketch/auto-constraints.ts";
import { inferLineEnd } from "../../../app/src/screens/sketch/snap.ts";
import type { LineTool } from "../../../app/src/screens/sketch/draw/line.ts";
import type { P } from "../../../app/src/screens/sketch/geometry.ts";
import { harness, onPoint, pointer, viewArc } from "./arc-harness.ts";
import { FakeEditor, PX_PER_MM } from "./fakes.ts";

const SQRT5 = Math.sqrt(5);

/** A point `along` mm from `start` in the unit direction `dir`, moved `offPx` screen px sideways (to the left of `dir`) at the scale `pxPerMm`. */
function pointAt(start: P, dir: P, along: number, offPx: number, pxPerMm: number): P {
  const side: P = [-dir[1], dir[0]];
  const off = offPx / pxPerMm;
  return [start[0] + dir[0] * along + side[0] * off, start[1] + dir[1] * along + side[1] * off];
}

/** The sketch of most tests: a slanted line l1 from a (0, 0) to b (20, 10); a chain would go on from b. */
function slanted(): FakeEditor {
  const e = new FakeEditor();
  e.seed({ points: [["a", 0, 0], ["b", 20, 10]], lines: [["l1", "a", "b"]] });
  return e;
}
/** The unit direction of l1 and the one perpendicular to it (to the left). */
const ALONG: P = [2 / SQRT5, 1 / SQRT5];
const ACROSS: P = [-1 / SQRT5, 2 / SQRT5];
const B: P = [20, 10];

describe("the pixel limit of the new kinds", () => {
  const view = slanted().view;
  const candidates = directionCandidates(view, "b", null);

  it("is the limit of horizontal and vertical", () => {
    expect(DIRECTION_TOLERANCE_PX).toBe(7);
  });

  it("takes the end onto the perpendicular just inside 7 px and leaves it just outside", () => {
    const inside = matchDirection(B, pointAt(B, ACROSS, 30, 6.99, PX_PER_MM), PX_PER_MM, candidates);
    expect(inside?.kind).toBe("perpendicular");
    expect(inside?.ref).toBe("l1");
    expect(inside?.deviationPx).toBeCloseTo(6.99, 6);
    expect(matchDirection(B, pointAt(B, ACROSS, 30, 7.01, PX_PER_MM), PX_PER_MM, candidates)).toBeNull();
  });

  it("puts the end on the ideal line: along the pointer, nothing sideways", () => {
    const m = matchDirection(B, pointAt(B, ACROSS, 30, 5, PX_PER_MM), PX_PER_MM, candidates)!;
    const d: P = [m.end[0] - B[0], m.end[1] - B[1]];
    // Perpendicular to l1 exactly, and as far along as the pointer was.
    expect(d[0] * ALONG[0] + d[1] * ALONG[1]).toBeCloseTo(0, 9);
    expect(Math.hypot(d[0], d[1])).toBeCloseTo(30, 9);
  });

  it("decides the same at every zoom for the same distance in pixels", () => {
    for (const pxPerMm of [0.5, 2, 10, 100, 2000]) {
      const along = 300 / pxPerMm;
      expect(matchDirection(B, pointAt(B, ACROSS, along, 6.9, pxPerMm), pxPerMm, candidates)?.kind).toBe("perpendicular");
      expect(matchDirection(B, pointAt(B, ACROSS, along, 7.1, pxPerMm), pxPerMm, candidates)).toBeNull();
    }
  });

  it("does not make the limit wider with the zoom: the same distance in mm differs in pixels", () => {
    // 0.69 mm sideways is 6.9 px at 10 px/mm and 69 px at 100 px/mm.
    const near = pointAt(B, ACROSS, 30, 0, 1);
    const off: P = [near[0] + ALONG[0] * 0.69, near[1] + ALONG[1] * 0.69];
    expect(matchDirection(B, off, 10, candidates)?.kind).toBe("perpendicular");
    expect(matchDirection(B, off, 100, candidates)).toBeNull();
  });

  it("gives no direction to a segment shorter than twice the limit (the rule of horizontal and vertical)", () => {
    expect(matchDirection(B, pointAt(B, ACROSS, 1.3, 0, PX_PER_MM), PX_PER_MM, candidates)).toBeNull();
    expect(matchDirection(B, pointAt(B, ACROSS, 1.5, 0, PX_PER_MM), PX_PER_MM, candidates)?.kind).toBe("perpendicular");
  });
});

describe("the order of preference", () => {
  it("horizontal and vertical come before the rest", () => {
    // l1 goes up almost vertically, so the perpendicular to it is almost horizontal: an end 4 px off the horizontal is within 7 px of both.
    const e = new FakeEditor();
    e.seed({ points: [["a", 0, 0], ["b", 0.5, 20]], lines: [["l1", "a", "b"]] });
    const candidates = directionCandidates(e.view, "b", null);
    const start: P = [0.5, 20];
    const end: P = [-28.5, 20.4];
    expect(matchDirection(start, end, PX_PER_MM, candidates)?.kind).toBe("perpendicular");
    const hv = inferLineEnd(start, end, PX_PER_MM, candidates);
    expect(hv?.kind).toBe("horizontal");
    expect(hv?.ref).toBeUndefined();
    expect(hv?.end[1]).toBe(start[1]);
    // Further than 7 px from the horizontal, the perpendicular is taken.
    expect(inferLineEnd(start, [-28.5, 20.9], PX_PER_MM, candidates)?.kind).toBe("perpendicular");
  });

  it("tangent comes before perpendicular and parallel", () => {
    // An arc ends at e (0, 10) and runs on to the left; a line from the right ends there too, in the same direction: tangent and parallel match.
    const e = new FakeEditor();
    e.seed({ points: [["c", 0, 0], ["s", 10, 0], ["e", 0, 10], ["f", 10, 10]], lines: [["l9", "f", "e"]] });
    e.view.arcs.push(viewArc("r1", "c", "s", "e"));
    const candidates = directionCandidates(e.view, "e", null);
    expect(candidates.map((c) => c.kind)).toEqual(["tangent", "perpendicular", "parallel"]);
    const m = matchDirection([0, 10], [-30, 10.4], PX_PER_MM, candidates);
    expect(m?.kind).toBe("tangent");
    expect(m?.ref).toBe("r1");
    // Without the arc the parallel to the line is taken.
    e.view.arcs.length = 0;
    expect(matchDirection([0, 10], [-30, 10.4], PX_PER_MM, directionCandidates(e.view, "e", null))?.kind).toBe("parallel");
  });

  it("perpendicular comes before parallel", () => {
    // The end lies along l1 (parallel to it) and across the reference line R, which is perpendicular to l1: perpendicular to R wins.
    const e = slanted();
    e.seed({ points: [["r1", 50, 0], ["r2", 40, 20]], lines: [["R", "r1", "r2"]] });
    const candidates = directionCandidates(e.view, "b", "R");
    const end = pointAt(B, ALONG, 30, 2, PX_PER_MM);
    const m = matchDirection(B, end, PX_PER_MM, candidates);
    expect(m?.kind).toBe("perpendicular");
    expect(m?.ref).toBe("R");
  });

  it("takes the nearer of two of the same kind and the line that ends at the start on a tie", () => {
    const e = slanted();
    // R has the direction of l1: a tie, and the line that ends at the start comes first.
    e.seed({ points: [["r1", 50, 0], ["r2", 70, 10]], lines: [["R", "r1", "r2"]] });
    const candidates = directionCandidates(e.view, "b", "R");
    expect(candidates.filter((c) => c.kind === "parallel").map((c) => c.ref)).toEqual(["l1", "R"]);
    expect(matchDirection(B, pointAt(B, ALONG, 30, 2, PX_PER_MM), PX_PER_MM, candidates)?.ref).toBe("l1");
    // A reference line 0.2 degrees off l1: both are within 7 px, and the one the pointer is nearer to is taken.
    const e2 = slanted();
    e2.seed({ points: [["r1", 50, 0], ["r2", 70, 10.1]], lines: [["R", "r1", "r2"]] });
    const c2 = directionCandidates(e2.view, "b", "R");
    const rdir = c2.find((c) => c.ref === "R" && c.kind === "parallel")!.dir;
    const onR: P = [B[0] + rdir[0] * 30, B[1] + rdir[1] * 30];
    const onL: P = [B[0] + ALONG[0] * 30, B[1] + ALONG[1] * 30];
    expect(matchDirection(B, onR, PX_PER_MM, c2)?.ref).toBe("R");
    expect(matchDirection(B, onL, PX_PER_MM, c2)?.ref).toBe("l1");
  });
});

describe("the lines it looks at", () => {
  it("continues only away from a line that ends at the start (a parallel to it is its extension), but takes the perpendicular on both sides", () => {
    const e = slanted();
    const candidates = directionCandidates(e.view, "b", null);
    const parallel = candidates.find((c) => c.kind === "parallel")!;
    expect(parallel.forwardOnly).toBe(true);
    expect(parallel.dir[0]).toBeCloseTo(ALONG[0], 9);
    expect(matchDirection(B, pointAt(B, ALONG, -30, 1, PX_PER_MM), PX_PER_MM, candidates)).toBeNull();
    expect(matchDirection(B, pointAt(B, ALONG, 30, 1, PX_PER_MM), PX_PER_MM, candidates)?.kind).toBe("parallel");
    expect(matchDirection(B, pointAt(B, ACROSS, 30, 1, PX_PER_MM), PX_PER_MM, candidates)?.kind).toBe("perpendicular");
    expect(matchDirection(B, pointAt(B, ACROSS, -30, 1, PX_PER_MM), PX_PER_MM, candidates)?.kind).toBe("perpendicular");
  });

  it("takes a line the start does not touch as the reference line, parallel on both sides", () => {
    const e = new FakeEditor();
    e.seed({ points: [["r1", 50, 0], ["r2", 40, 20]], lines: [["R", "r1", "r2"]] });
    // A start that is no point of the sketch: only the reference line counts.
    const candidates = directionCandidates(e.view, undefined, "R");
    expect(candidates.map((c) => c.kind)).toEqual(["perpendicular", "parallel"]);
    const dir = candidates[1]!.dir;
    const start: P = [0, 0];
    for (const sign of [1, -1]) {
      expect(matchDirection(start, [sign * dir[0] * 25, sign * dir[1] * 25], PX_PER_MM, candidates)?.kind).toBe("parallel");
    }
  });

  it("counts the line that ends at the start only once when it is also the reference line", () => {
    const candidates = directionCandidates(slanted().view, "b", "l1");
    expect(candidates).toHaveLength(2);
  });

  it("forgets a reference line that is gone, and ignores one of no length", () => {
    const e = slanted();
    expect(directionCandidates(e.view, undefined, "l77")).toEqual([]);
    e.seed({ points: [["q1", 5, 5], ["q2", 5, 5]], lines: [["Q", "q1", "q2"]] });
    expect(directionCandidates(e.view, undefined, "Q")).toEqual([]);
  });

  it("takes the edge of the face a sketch lies on as a line to be perpendicular or parallel to", () => {
    const e = new FakeEditor();
    e.view.projected = { points: [{ id: "@vertex:1", x: 0, y: 0 }, { id: "@vertex:2", x: 40, y: 0 }], lines: [{ id: "@edge:1", p1: "@vertex:1", p2: "@vertex:2" }], circles: [], arcs: [] };
    const candidates = directionCandidates(e.view, "@vertex:2", null);
    expect(candidates.map((c) => c.ref)).toEqual(["@edge:1", "@edge:1"]);
  });

  it("starts nothing from a start that is free", () => {
    expect(directionCandidates(slanted().view, undefined, null)).toEqual([]);
  });
});

describe("the tangent at the end of a curve", () => {
  const near = (got: P | undefined, want: P) => {
    expect(got?.[0]).toBeCloseTo(want[0], 9);
    expect(got?.[1]).toBeCloseTo(want[1], 9);
  };

  it("an arc runs on counter-clockwise past its end and clockwise past its start", () => {
    const e = new FakeEditor();
    e.seed({ points: [["c", 0, 0], ["s", 10, 0], ["e", 0, 10]] });
    e.view.arcs.push(viewArc("r1", "c", "s", "e"));
    near(curveEndAt(e.view, "e")?.dir, [-1, 0]);
    near(curveEndAt(e.view, "s")?.dir, [0, -1]);
    expect(curveEndAt(e.view, "c")).toBeNull();
  });

  it("an elliptical arc runs on along the ellipse", () => {
    const e = new FakeEditor();
    e.seed({ points: [["c", 0, 0], ["M", 10, 0], ["N", 0, 5], ["s", 10, 0], ["e", 0, 5]] });
    e.view.ellipseArcs.push({ id: "u1", center: "c", majorEnd: "M", minorEnd: "N", start: "s", end: "e", construction: false, state: "under" });
    near(curveEndAt(e.view, "e")?.dir, [-1, 0]);
    near(curveEndAt(e.view, "s")?.dir, [0, -1]);
    // At a point between the axes the tangent is not along an axis: (4, 2.5 * sqrt(1 - 0.16)) on the ellipse 10 x 5.
    e.seed({ points: [["m", 6, 4]] });
    e.view.ellipseArcs.push({ id: "u2", center: "c", majorEnd: "M", minorEnd: "N", start: "s", end: "m", construction: false, state: "under" });
    const t = curveEndAt(e.view, "m")!;
    // The gradient of x^2/100 + y^2/25 at (6, 4) is (0.12, 0.32); the tangent is perpendicular to it, counter-clockwise.
    expect(t.id).toBe("u2");
    near(t.dir, [-0.32 / Math.hypot(0.12, 0.32), 0.12 / Math.hypot(0.12, 0.32)]);
  });

  it("an open spline runs on the way its first or last pole points away from", () => {
    const e = new FakeEditor();
    e.seed({ points: [["pa", 0, 0], ["pb", 10, 0], ["pc", 10, 10]] });
    e.view.splines.push({ id: "s1", degree: 2, poles: ["pa", "pb", "pc"], knots: [0, 1], mults: [3, 3], construction: false, state: "under" });
    near(curveEndAt(e.view, "pa")?.dir, [-1, 0]);
    near(curveEndAt(e.view, "pc")?.dir, [0, 1]);
    // The middle pole is no end; a closed spline has none.
    expect(curveEndAt(e.view, "pb")).toBeNull();
    e.view.splines[0] = { ...e.view.splines[0]!, periodic: true };
    expect(curveEndAt(e.view, "pa")).toBeNull();
  });

  it("a conic runs on away from its apex at both ends", () => {
    const e = new FakeEditor();
    e.seed({ points: [["k1", 0, 0], ["k2", 10, 0], ["k3", 10, 10]] });
    e.view.conics.push({ id: "n1", start: "k1", apex: "k2", end: "k3", rho: { value: 0.4 }, construction: false, state: "under" });
    near(curveEndAt(e.view, "k1")?.dir, [-1, 0]);
    near(curveEndAt(e.view, "k3")?.dir, [0, 1]);
    // The apex is no end of the conic.
    expect(curveEndAt(e.view, "k2")).toBeNull();
  });

  it("takes the newest curve when several end at the point", () => {
    const e = new FakeEditor();
    e.seed({ points: [["c", 0, 0], ["s", 10, 0], ["e", 0, 10], ["c2", 0, 20], ["s2", 10, 20]] });
    e.view.arcs.push(viewArc("r3", "c", "s", "e"), viewArc("r8", "c2", "s2", "e"));
    expect(curveEndAt(e.view, "e")?.id).toBe("r8");
  });
});

// ---------------------------------------------------------------------------------------------------- the line tool

const constraintCalls = (h: ReturnType<typeof lineTool>) => h.editor.calls.filter((c) => c.name === "addConstraint").map((c) => c.args.slice(0, 2) as [string, string[]]);
/** The options of the constraint calls: the silent automatic constraint asks the engine for no explanation of a refusal nobody sees. */
const constraintOptions = (h: ReturnType<typeof lineTool>) => h.editor.calls.filter((c) => c.name === "addConstraint").map((c) => c.args[2]);
const lineCalls = (h: ReturnType<typeof lineTool>) => h.editor.calls.filter((c) => c.name === "addLine");
const names = (h: ReturnType<typeof lineTool>) => h.editor.calls.map((c) => c.name);

function lineTool(seed?: Parameters<FakeEditor["seed"]>[0]) {
  return harness<LineTool>("line", seed);
}

/** A chain with the slanted first segment (0, 0) to (20, 10) drawn: the tool stands on its end, the line is l-something of the fake editor. */
async function chain() {
  const h = lineTool();
  await h.click(0, 0);
  await h.click(20, 10);
  expect(h.tool.inProgress()).toBe(true);
  return h;
}

describe("the line tool takes the end onto a perpendicular, tangent or parallel", () => {
  it("makes the line perpendicular to the segment before it, in one undo step with the line", async () => {
    const h = await chain();
    const first = h.editor.view.lines[0]!.id;
    const undoBefore = h.editor.undoSteps;
    // 5 px (0.5 mm) beside the exact perpendicular from (20, 10).
    const end = pointAt(B, ACROSS, 30, 5, PX_PER_MM);
    h.tool.hover(pointer(end[0], end[1]));
    expect(h.tool.preview()?.hints?.map((x) => x.kind)).toContain("perpendicular");
    await h.click(end[0], end[1]);
    const [, , opts] = lineCalls(h)[1]!.args as [unknown, { x: number; y: number }, unknown];
    expect(opts).toEqual({});
    const second = h.editor.view.lines[1]!;
    expect(constraintCalls(h)).toEqual([["perpendicular", [first, second.id]]]);
    expect(constraintOptions(h)).toEqual([{ explain: false }]);
    // The end of the new line lies exactly on the perpendicular through (20, 10).
    const b = h.editor.view.points.find((p) => p.id === second.p2)!;
    expect((b.x - B[0]) * ALONG[0] + (b.y - B[1]) * ALONG[1]).toBeCloseTo(0, 9);
    expect(h.editor.undoSteps - undoBefore).toBe(1);
    expect(names(h).slice(-4)).toEqual(["beginGroup", "addLine", "addConstraint", "closeGroup"]);
    // The chain goes on from the new end.
    expect(h.tool.inProgress()).toBe(true);
    expect(h.actions.at(-1)).toMatchObject({ kind: "constraint", constraint: { kind: "perpendicular" } });
  });

  it("shows the parallel hint at the middle of the rubber band and puts the square on the ideal end", async () => {
    const h = await chain();
    const end = pointAt(B, ALONG, 30, 4, PX_PER_MM);
    h.tool.hover(pointer(end[0], end[1]));
    const hint = h.tool.preview()!.hints!.find((x) => x.kind === "parallel")!;
    const ideal: P = [B[0] + ALONG[0] * 30, B[1] + ALONG[1] * 30];
    expect(hint.at[0]).toBeCloseTo((B[0] + ideal[0]) / 2, 3);
    expect(h.tool.cursorAt()?.snapped).toBe(true);
    expect(h.tool.cursorAt()?.at[1]).toBeCloseTo(ideal[1], 3);
  });

  it("leaves the end where the pointer is when it is further than 7 px from every ideal direction", async () => {
    const h = await chain();
    const end = pointAt(B, ACROSS, 30, 8, PX_PER_MM);
    h.tool.hover(pointer(end[0], end[1]));
    expect(h.tool.preview()!.hints!.filter((x) => x.kind !== "coincident")).toEqual([]);
    await h.click(end[0], end[1]);
    expect(constraintCalls(h)).toEqual([]);
    expect(names(h)).not.toContain("beginGroup");
    expect(h.editor.view.points.at(-1)).toMatchObject({ x: end[0], y: end[1] });
  });

  // An arc of radius 10 around the origin from 0 to 45 degrees; it runs on at its end up and to the left, not along an axis.
  const E: P = [10 * Math.SQRT1_2, 10 * Math.SQRT1_2];
  const RUN: P = [-Math.SQRT1_2, Math.SQRT1_2];
  const arcTool = () => {
    const h = lineTool({ points: [["c", 0, 0], ["s", 10, 0], ["e", E[0], E[1]]] });
    h.editor.view.arcs.push(viewArc("r1", "c", "s", "e"));
    return h;
  };

  it("takes a tangent line out of the end of an arc, and the arc is named before the new line", async () => {
    const h = arcTool();
    await h.click(E[0], E[1], onPoint("e"));
    const end = pointAt(E, RUN, 30, 5, PX_PER_MM);
    h.tool.hover(pointer(end[0], end[1]));
    const hints = h.tool.preview()!.hints!;
    expect(hints.find((x) => x.kind === "tangent")?.at).toEqual([E[0], E[1]]);
    await h.click(end[0], end[1]);
    const made = h.editor.view.lines.at(-1)!;
    expect(constraintCalls(h)).toEqual([["tangent", ["r1", made.id]]]);
    // On the ideal line: the end is where the arc runs on, 30 mm from its end.
    const p = h.editor.view.points.find((q) => q.id === made.p2)!;
    expect(p.x).toBeCloseTo(E[0] + RUN[0] * 30, 9);
    expect(p.y).toBeCloseTo(E[1] + RUN[1] * 30, 9);
    expect(h.editor.undoSteps).toBe(1);
  });

  it("does not run on backwards along the tangent", async () => {
    const h = arcTool();
    await h.click(E[0], E[1], onPoint("e"));
    const end = pointAt(E, RUN, -30, 2, PX_PER_MM);
    h.tool.hover(pointer(end[0], end[1]));
    expect(h.tool.preview()!.hints!.map((x) => x.kind)).not.toContain("tangent");
  });

  it("gives horizontal to an arc end whose tangent is horizontal (horizontal comes first)", async () => {
    const h = lineTool({ points: [["c", 0, 0], ["s", 10, 0], ["e", 0, 10]] });
    h.editor.view.arcs.push(viewArc("r1", "c", "s", "e"));
    await h.click(0, 10, onPoint("e"));
    h.tool.hover(pointer(-30, 10.5));
    expect(h.tool.preview()!.hints!.map((x) => x.kind)).toEqual(["horizontal"]);
  });

  it("takes the line the pointer was over last as the reference line, also after the chain was ended", async () => {
    const h = lineTool({ points: [["r1", 50, 0], ["r2", 70, 12]], lines: [["R", "r1", "r2"]] });
    h.tool.hover(pointer(60, 6, { kind: "line", id: "R", u: 60, v: 6 }));
    h.tool.hover(pointer(0, 0));
    await h.click(0, 0);
    const rdir: P = [20 / Math.hypot(20, 12), 12 / Math.hypot(20, 12)];
    const end = pointAt([0, 0], rdir, 30, 3, PX_PER_MM);
    await h.click(end[0], end[1]);
    const made = h.editor.view.lines.at(-1)!;
    expect(constraintCalls(h)).toEqual([["parallel", ["R", made.id]]]);
    // Esc ends the chain; the reference line stays with the tool.
    h.tool.reset();
    await h.click(0, 40);
    const end2 = pointAt([0, 40], rdir, 30, 3, PX_PER_MM);
    await h.click(end2[0], end2[1]);
    expect(constraintCalls(h)).toHaveLength(2);
  });

  it("takes a deleted reference line out of the rule", async () => {
    const h = lineTool({ points: [["r1", 50, 0], ["r2", 70, 12]], lines: [["R", "r1", "r2"]] });
    h.tool.hover(pointer(60, 6, { kind: "line", id: "R", u: 60, v: 6 }));
    h.editor.view.lines.length = 0;
    await h.click(0, 0);
    const rdir: P = [20 / Math.hypot(20, 12), 12 / Math.hypot(20, 12)];
    const end = pointAt([0, 0], rdir, 30, 3, PX_PER_MM);
    await h.click(end[0], end[1]);
    expect(constraintCalls(h)).toEqual([]);
  });

  it("gives horizontal or vertical to a segment that is also near a perpendicular, and no extra constraint", async () => {
    const h = lineTool();
    await h.click(0, 0);
    await h.click(0.5, 20);
    // The perpendicular to the first segment is nearly horizontal: the end is within 7 px of both, and horizontal is taken.
    const candidates = directionCandidates(h.editor.view, h.editor.view.lines[0]!.p2, null);
    expect(matchDirection([0.5, 20], [-28.5, 20.4], PX_PER_MM, candidates)?.kind).toBe("perpendicular");
    h.tool.hover(pointer(-28.5, 20.4));
    expect(h.tool.preview()!.hints!.map((x) => x.kind)).toEqual(["horizontal"]);
    await h.click(-28.5, 20.4);
    expect(constraintCalls(h)).toEqual([]);
    expect(lineCalls(h)[1]!.args[2]).toEqual({ angle: { value: 0, unit: "deg" } });
  });

  it("does not take a snapped end (an existing point or a curve) onto a direction", async () => {
    const h = lineTool();
    await h.click(0, 0);
    await h.click(20, 10);
    const end = pointAt(B, ACROSS, 30, 2, PX_PER_MM);
    await h.click(end[0], end[1], { kind: "line", id: "l1", u: end[0], v: end[1] });
    expect(constraintCalls(h)).toEqual([]);
  });

  it("makes no inference while a length or an angle is typed", async () => {
    const h = await chain();
    const end = pointAt(B, ACROSS, 30, 2, PX_PER_MM);
    h.tool.hover(pointer(end[0], end[1]));
    h.tool.typed.setText("length", "25");
    await h.tool.commitTyped();
    expect(constraintCalls(h)).toEqual([]);
    expect(lineCalls(h)[1]!.args[2]).toMatchObject({ length: { value: 25, unit: "mm" } });
  });

  it("keeps the line when the solver refuses the constraint, says nothing, and the chain goes on", async () => {
    const h = await chain();
    h.editor.refuse = (name) => (name === "addConstraint" ? { ok: false, reason: "rejected", problem: { code: "sketch_redundant" } } as never : undefined);
    const end = pointAt(B, ACROSS, 30, 2, PX_PER_MM);
    await h.click(end[0], end[1]);
    expect(h.editor.view.lines).toHaveLength(2);
    expect(h.editor.view.constraints).toEqual([]);
    expect(h.tool.inProgress()).toBe(true);
    // The constraint was run silently: the user gets no dialog for something he did not ask for.
    expect(h.actions.at(-1)).toMatchObject({ kind: "constraint" });
  });

  it("decides the same at another zoom for the same pixel distance", async () => {
    for (const pxPerMm of [2, 100]) {
      const h = lineTool();
      h.ctx.pxPerMm = () => pxPerMm;
      const a: P = [0, 0];
      const b: P = [200 / pxPerMm, 100 / pxPerMm];
      await h.click(a[0], a[1]);
      await h.click(b[0], b[1]);
      const hit = pointAt(b, ACROSS, 300 / pxPerMm, 6.5, pxPerMm);
      h.tool.hover(pointer(hit[0], hit[1]));
      expect(h.tool.preview()!.hints!.map((x) => x.kind)).toContain("perpendicular");
      const miss = pointAt(b, ACROSS, 300 / pxPerMm, 7.5, pxPerMm);
      h.tool.hover(pointer(miss[0], miss[1]));
      expect(h.tool.preview()!.hints!.map((x) => x.kind)).not.toContain("perpendicular");
    }
  });

  it("first segment of a chain that starts on the end of a line is perpendicular to that line", async () => {
    const h = lineTool({ points: [["a", 0, 0], ["b", 20, 10]], lines: [["l1", "a", "b"]] });
    await h.click(20, 10, onPoint("b"));
    const end = pointAt(B, ACROSS, 30, 2, PX_PER_MM);
    await h.click(end[0], end[1]);
    const made = h.editor.view.lines.at(-1)!;
    expect(constraintCalls(h)).toEqual([["perpendicular", ["l1", made.id]]]);
  });
});
