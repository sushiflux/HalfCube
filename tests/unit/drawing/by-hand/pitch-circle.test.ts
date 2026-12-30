// The pitch circle through picked holes: what it is computed from, when it is refused, and what is drawn.
import { describe, expect, it } from "vitest";
import type { DrawingCentre } from "../../../../app/src/document/types.ts";
import { centreDrawing, centreGeometry, centreMarks, newCentreIssue, readCentre, withoutHoleCrosses, type CentreContext, type CentreGeometry } from "../../../../app/src/drawing/by-hand/centre-lines.ts";
import { basisOf } from "../../../../app/src/drawing/viewspace.ts";
import type { DrawingAnchorResult, DrawingShape } from "../../../../app/src/engine/generated/protocol.ts";
import { circleShape, cylinderShape, edge, lineShape, view } from "./shapes-of.ts";

const context: CentreContext = { basis: basisOf("front"), lines: [], bodies: [{ body: "b1", path: [], name: "Flange" }] };
const round = (degrees: number, radius = 40, hole = 3): DrawingShape =>
  circleShape(100 + radius * Math.cos((degrees * Math.PI) / 180), 50 + radius * Math.sin((degrees * Math.PI) / 180), hole);
const centreOf = (count: number): DrawingCentre => ({ id: "z9", view: "z1", a: edge("h0"), more: Array.from({ length: count - 1 }, (_, i) => edge(`h${i + 1}`)) });
const of = (shapes: DrawingShape[]) => centreGeometry(centreOf(shapes.length), { a: shapes[0]!, more: shapes.slice(1) }, context);
const even = (count: number) => Array.from({ length: count }, (_, i) => round(90 + (i * 360) / count));
const answers = (shapes: DrawingShape[]) => {
  const all = shapes.map((shape): DrawingAnchorResult => ({ state: "ok", shape }));
  return { a: all[0]!, more: all.slice(1) };
};
const circle = (found: CentreGeometry | string) => {
  if (typeof found === "string" || found.kind !== "circle") throw new Error(`no circle: ${JSON.stringify(found)}`);
  return found;
};

describe("the pitch circle", () => {
  it.each([3, 6, 99])("goes through %i holes", (count) => {
    const found = circle(of(even(count)));
    expect(found.u).toBeCloseTo(100, 8);
    expect(found.v).toBeCloseTo(50, 8);
    expect(found.r).toBeCloseTo(40, 8);
    expect(found.holes).toHaveLength(count);
  });

  it("takes holes spread unevenly, on a short piece of the circle and seen as round faces", () => {
    expect(circle(of([round(0), round(10), round(25)])).r).toBeCloseTo(40, 6);
    expect(circle(of([cylinderShape(140, 50, 3), round(90), round(200)])).r).toBeCloseTo(40, 8);
  });

  it("says why there is none", () => {
    expect(of([round(0), round(120)])).toBe("tooFew");
    expect(of([round(0), round(90), round(180), round(270, 40.02)])).toBe("notOnCircle");
    expect(circle(of([round(0), round(90), round(180), round(270, 40.005)])).r).toBeCloseTo(40, 2);
    expect(of([circleShape(0, 0, 3), circleShape(10, 0, 3), circleShape(20, 0, 3)])).toBe("inLine");
    expect(of([round(0), round(0, 40, 5), round(90)])).toBe("holeTwice");
    expect(of([round(0), round(90), lineShape(0, 0, 1, 1)])).toBe("notRound");
    expect(of([round(0), round(90), circleShape(0, 0, 3, { x: 0, y: 0, z: 1 })])).toBe("axesNotParallel");
    const sideways = { x: 1, y: 0, z: 0 }, slanted = { x: 0, y: 0.8, z: 0.6 };
    for (const axis of [sideways, slanted]) {
      expect(of([circleShape(0, 0, 3, axis), circleShape(10, 0, 3, axis), circleShape(0, 9, 3, axis)])).toBe("fromSide");
      expect(of([cylinderShape(0, 0, 3, axis), cylinderShape(10, 0, 3, axis), cylinderShape(0, 9, 3, axis)])).toBe("fromSide");
    }
  });

  it("is lost when a hole is gone or has left the circle, and shows the stray circle for the screen alone", () => {
    const centre = centreOf(4);
    const good = [round(0), round(90), round(180), round(270)];
    expect(readCentre(centre, context, answers(good)).state).toBe("ok");
    expect(readCentre(centre, context, undefined)).toEqual({ state: "pending" });
    expect(readCentre(centre, context, { a: { state: "lost" }, more: answers(good).more })).toEqual({ state: "lost" });
    expect(readCentre(centre, context, { a: answers(good).a, more: [{ state: "notBuilt" }, ...answers(good).more.slice(1)] })).toEqual({ state: "unknown" });
    const moved = readCentre(centre, context, answers([round(0), round(90), round(180), round(270, 30)]));
    expect(moved).toMatchObject({ state: "lost", refusal: "notOnCircle", stray: { kind: "circle" } });
    expect(moved.geometry).toBeUndefined();
    const marks = centreMarks({ kind: "centre", id: "z9" }, centreDrawing(moved.stray!, view()), [], [], true);
    expect(marks.length).toBeGreaterThan(0);
    expect(marks.every((m) => m.screenOnly)).toBe(true);
  });

  it("is a chain circle with a stroke along the radius at each hole", () => {
    const drawing = centreDrawing(circle(of(even(6))), view());
    // Upright at the top and the bottom, slanted at the four others.
    expect([drawing.runs.length, drawing.slanted.length]).toEqual([2, 4]);
    expect(drawing.runs[0]!.to - drawing.runs[0]!.from).toBeCloseTo(10);
    const marks = centreMarks({ kind: "centre", id: "z9" }, drawing, [], []);
    expect(marks).toHaveLength(7);
    expect(marks[0]!.curves[0]).toEqual({ kind: "circle", center: drawing.circle!.centre, radius: drawing.circle!.radius });
    const [long, gap, dot] = marks[0]!.dash!;
    const periods = (2 * Math.PI * 40) / (long! + 2 * gap! + dot!);
    expect(periods).toBeCloseTo(Math.round(periods), 2);
    expect(centreDrawing({ kind: "circle", u: 0, v: 0, r: 1, holes: [] }, view())).toEqual({ runs: [], slanted: [] });
  });

  it("opens where a text stands", () => {
    const drawing = centreDrawing(circle(of(even(6))), view());
    const { centre, radius } = drawing.circle!;
    const at = (x: number, y: number) => centreMarks({ kind: "centre", id: "z9" }, drawing, [{ x, y, width: 8, height: 4 }], []).filter((m) => m.curves[0]!.kind !== "line");
    // On the right, where the arcs close: still one piece.
    expect(at(centre.x + radius - 4, centre.y - 2).map((m) => m.curves[0]!.kind)).toEqual(["arc"]);
    expect(at(centre.x - 4, centre.y - radius - 2).map((m) => m.curves[0]!.kind)).toEqual(["arc"]);
    expect(at(centre.x - 4, centre.y - 2).map((m) => m.curves[0]!.kind)).toEqual(["circle"]);
    expect(centreMarks({ kind: "centre", id: "z9" }, drawing, [{ x: 0, y: -100, width: 500, height: 500 }], []).filter((m) => m.curves[0]!.kind !== "line")).toEqual([]);
  });

  it("is not added twice, but automatic marks under its strokes do not stand for it", () => {
    const made = centreOf(4);
    const drawing = centreDrawing(circle(of([round(0), round(90), round(180), round(270)])), view());
    expect(newCentreIssue(made, drawing, [], drawing.runs)).toBeNull();
    expect(newCentreIssue(made, drawing, [{ ...made, id: "z2", a: edge("h3"), more: [edge("h0"), edge("h1"), edge("h2")] }], [])).toBe("there");
  });

  it("takes the place of the automatic crosses at its holes only", () => {
    const hole = { x: 20, y: 30 };
    const cross = [{ horizontal: true, at: 30, from: 15, to: 25 }, { horizontal: false, at: 20, from: 25, to: 35 }];
    const other = [{ horizontal: true, at: 30, from: 40, to: 60 }, { horizontal: false, at: 20, from: 50, to: 70 }];
    expect(withoutHoleCrosses([...cross, ...other], [hole])).toEqual(other);
  });
});
