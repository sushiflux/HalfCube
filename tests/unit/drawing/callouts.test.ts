// Notes with a line to a place: the end lies on the curve at its share, goes along when the part changes, and a lost one is shown on the screen only.
import { describe, expect, it } from "vitest";
import type { DrawingCallout, DrawingView } from "../../../app/src/document/types.ts";
import { calloutMarks, calloutPieces, calloutSpotOf, curvePoints, pointAt, shareAt, viewOnPaper, type CalloutView } from "../../../app/src/drawing/callouts.ts";
import type { FlatCurve, FlatPoint, ViewLine, ViewLines } from "../../../app/src/drawing/curves.ts";
import { paperView } from "../../../app/src/drawing/dimension.ts";
import type { ShownBody } from "../../../app/src/drawing/types.ts";
import { measure } from "./sheet-helpers.ts";

const bodies: readonly ShownBody[] = [{ body: "b1", path: [], name: "Platte" }];
const frame = { x: 20, y: 10, width: 390, height: 277 };
const view: DrawingView = { id: "z3", kind: "top", shown: [], omitted: [], sight: [] };
const paper = paperView({ minU: 0, minV: 0, maxU: 200, maxV: 100 }, 50, 50, 1);
const line = (curve: FlatCurve, name: string, extra: Partial<ViewLine> = {}): ViewLine => ({ curve, name, class: "sharp", visible: true, entry: 0, ...extra });
const linesOf = (...lines: ViewLine[]): ViewLines => ({ trust: "exact", doubts: [], leftOut: [], box: { minU: 0, minV: 0, maxU: 200, maxV: 100 }, lines });
const straight = (x1: number, y1: number, x2: number, y2: number): FlatCurve => ({ kind: "line", start: { x: x1, y: y1 }, end: { x: x2, y: y2 } });

const spot = { kind: "edge", at: { body: "b1" }, edge: "e1" } as const;
const note = (extra: Partial<DrawingCallout> = {}): DrawingCallout => ({ id: "z9", view: "z3", spot, share: 0.5, text: "Kante gebrochen", to: { x: 10, y: -10 }, ...extra });
const draw = (callouts: readonly DrawingCallout[], lines: ViewLines | undefined) =>
  calloutMarks({ callouts, views: new Map<string, CalloutView>([["z3", { view, lines, paper: lines ? paper : null }]]), bodies, frame, measure });

describe("points on curves", () => {
  const near = (p: FlatPoint, x: number, y: number) => {
    expect(p.x).toBeCloseTo(x, 1);
    expect(p.y).toBeCloseTo(y, 1);
  };

  it("runs a circle and its arcs on the circle, counter-clockwise for the eye unless said", () => {
    const center = { x: 10, y: 10 };
    for (const p of curvePoints({ kind: "circle", center, radius: 5 })) expect(Math.hypot(p.x - 10, p.y - 10)).toBeCloseTo(5, 6);
    const arc = curvePoints({ kind: "arc", center, radius: 5, start: { x: 15, y: 10 }, end: { x: 10, y: 5 } });
    near(pointAt([arc], 0.5), 10 + 5 * Math.SQRT1_2, 10 - 5 * Math.SQRT1_2);
    const long = curvePoints({ kind: "arc", center, radius: 5, start: { x: 15, y: 10 }, end: { x: 10, y: 5 }, clockwise: true });
    near(pointAt([long], 1 / 3), 10, 15);
    near(long.at(-1)!, 10, 5);
  });

  it("starts and ends an arc of an ellipse at its ends", () => {
    const curve = { kind: "ellipseArc", center: { x: 0, y: 0 }, major: { x: 1, y: 0 }, longRadius: 10, shortRadius: 5, start: { x: 10, y: 0 }, end: { x: 0, y: -5 } } as const;
    const points = curvePoints(curve);
    near(points[0]!, 10, 0);
    near(points.at(-1)!, 0, -5);
    for (const p of points) {
      expect((p.x / 10) ** 2 + (p.y / 5) ** 2).toBeCloseTo(1, 6);
      expect(p.y).toBeLessThanOrEqual(1e-9);
    }
  });

  it("lies on a spline, not on its control polygon", () => {
    const points = curvePoints({ kind: "spline", degree: 2, periodic: false, poles: [{ x: 0, y: 0 }, { x: 10, y: 20 }, { x: 20, y: 0 }], weights: [1, 1, 1], knots: [0, 1], multiplicities: [3, 3] });
    const middle = pointAt([points], 0.5);
    expect(middle.x).toBeCloseTo(10, 1);
    expect(middle.y).toBeCloseTo(10, 1);
  });

  it("finds the share of a point again", () => {
    const pieces = [curvePoints(straight(0, 0, 10, 0)), curvePoints(straight(20, 0, 30, 0))];
    expect(shareAt(pieces, { x: 25, y: 3 })).toBe(0.75);
    near(pointAt(pieces, 0.75), 25, 0);
    near(pointAt(pieces, 0), 0, 0);
    near(pointAt(pieces, 2), 30, 0);
  });
});

describe("a note with a line", () => {
  it("ends on its edge at its share, whichever way the engine lists the edge", () => {
    const one = draw([note()], linesOf(line(straight(0, 100, 200, 100), "e1")));
    const other = draw([note()], linesOf(line(straight(200, 100, 0, 100), "e1")));
    expect(one.touches.get("z9")).toEqual({ x: 150, y: 50 });
    expect(other.touches.get("z9")).toEqual(one.touches.get("z9"));
    expect(one.states.get("z9")).toBe("ok");
    expect(one.marks.map((m) => m.kind)).toEqual(["stroke", "fill", "text"]);
  });

  it("goes along when the part gets longer", () => {
    const longer = draw([note({ share: 0.25 })], linesOf(line(straight(0, 100, 120, 100), "e1")));
    expect(longer.touches.get("z9")).toEqual({ x: 80, y: 50 });
  });

  it("keeps to the seen pieces of an edge that is partly hidden", () => {
    const lines = linesOf(line(straight(0, 100, 50, 100), "e1", { visible: false }), line(straight(50, 100, 150, 100), "e1"));
    expect(calloutPieces(spot, view, lines, paper, bodies)).toHaveLength(1);
    expect(calloutPieces(spot, view, linesOf(lines.lines[0]!), paper, bodies)).toEqual([]);
    expect(calloutPieces(spot, { ...view, hidden: true }, linesOf(lines.lines[0]!), paper, bodies)).toHaveLength(1);
  });

  it("finds an outline and a cut by the face", () => {
    const lines = linesOf(line(straight(0, 0, 10, 0), "f1", { class: "outline" }), line(straight(0, 10, 10, 10), "f1", { class: "cut" }));
    const at = { body: "b1" };
    expect(calloutPieces({ kind: "outline", at, face: "f1" }, view, lines, paper, bodies)[0]![0]).toEqual({ x: 50, y: 150 });
    expect(calloutPieces({ kind: "cut", at, face: "f1" }, view, lines, paper, bodies)[0]![0]).toEqual({ x: 50, y: 140 });
    expect(calloutPieces(spot, view, lines, paper, bodies)).toEqual([]);
    expect(calloutSpotOf(0, "f1", "outline", bodies)).toEqual({ kind: "outline", at, face: "f1" });
    expect(calloutSpotOf(0, "f1", "cut", bodies)).toEqual({ kind: "cut", at, face: "f1" });
    expect(calloutSpotOf(0, "e1", "smooth", bodies)).toEqual({ kind: "edge", at, edge: "e1" });
    expect(calloutSpotOf(3, "e1", "sharp", bodies)).toBeNull();
    expect(calloutSpotOf(0, "f1", "break", bodies)).toBeNull();
  });

  it("wraps a long text into lines and loses no sign", () => {
    const long = "Vor dem Verleimen die Flächen fein schleifen und die Dübellöcher vom Staub befreien, ".repeat(2).trim();
    const out = draw([note({ text: long })], linesOf(line(straight(0, 100, 200, 100), "e1")));
    const words = out.marks.flatMap((m) => (m.kind === "text" ? [m.text] : []));
    expect(words.length).toBeGreaterThan(1);
    expect(words.join(" ")).toBe(long);
    expect(out.boxes.get("z9")!.width).toBeLessThanOrEqual(80.5);
  });

  it("keeps its words inside the frame wherever they were put", () => {
    const lines = linesOf(line(straight(0, 100, 200, 100), "e1"));
    for (const to of [{ x: 900, y: -900 }, { x: -900, y: 900 }, { x: 0, y: -45 }]) {
      const b = draw([note({ to, text: "Vor dem Verleimen die Kanten brechen und alles fein schleifen" })], lines).boxes.get("z9")!;
      expect(b.x).toBeGreaterThanOrEqual(frame.x);
      expect(b.y).toBeGreaterThanOrEqual(frame.y);
      expect(b.x + b.width).toBeLessThanOrEqual(frame.x + frame.width);
      expect(b.y + b.height).toBeLessThanOrEqual(frame.y + frame.height);
    }
  });

  it("shows a lost note on the screen only and without a line", () => {
    const out = draw([note({ spot: { kind: "edge", at: { body: "b1" }, edge: "gone" } })], linesOf(line(straight(0, 0, 10, 0), "e1")));
    expect(out.states.get("z9")).toBe("lost");
    expect(out.marks.map((m) => [m.kind, m.screenOnly])).toEqual([["text", true]]);
  });

  it("draws nothing before the view is calculated, and nothing of a view that is off the sheet", () => {
    expect(draw([note()], undefined).states.get("z9")).toBe("pending");
    expect(calloutMarks({ callouts: [note()], views: new Map(), bodies, frame, measure }).marks).toEqual([]);
  });

  it("finds a view again on a finished sheet", () => {
    const scene = { views: new Map([["z3", { x: 50, y: 50, width: 100, height: 50 }]]), scale: { paper: 1, model: 2 } };
    expect(viewOnPaper(scene, "z3", linesOf())!.at(200, 0)).toEqual({ x: 150, y: 100 });
    expect(viewOnPaper(scene, "z4", linesOf())).toBeNull();
  });
});
