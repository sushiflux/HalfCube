// The model side of the projections of a sketch: writing them into the document, the refusal of a body made after the
// sketch, which projection a projected element came from, undoing the link of one source and what goes when one source is removed
// (model/sketch-projections.ts), and where a
// sketch with projections lies (model/sketch-frames.ts: it needs the engine's rebuild on an origin plane too).
import { describe, expect, it } from "vitest";
import type { HalfCubeDocument, ProjectionSource, SketchFeature, SketchProjection } from "../../../app/src/document/types.ts";
import type { ProjectedGeometry, StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { EMPTY_PROJECTED, originSketchFrame, sketchNeedsEngineState, sketchPlaneKey, sketchPlaneState, solvePlaneOf } from "../../../app/src/model/sketch-frames.ts";
import {
  constraintsOn,
  idsOfSource,
  projectionOf,
  projectionRefusal,
  removeSourceAt,
  sameProjections,
  sourceIndex,
  unlinkSource,
  withoutProjected,
  withProjections,
  type UnlinkDraft,
} from "../../../app/src/model/sketch-projections.ts";
import { Invalid } from "../../../app/src/model/sketch-shape.ts";
import { meshStep, sum } from "../model/mesh-fixture.ts";
import { faceDisc, faceSketchDocument, topFaceFrame, topFaceProjected } from "../../fixtures/engine/cases.ts";

const edge = (body: string, name: string): ProjectionSource => ({ kind: "bodyEdge", edge: { body, edge: name } });
const face = (body: string, name: string): ProjectionSource => ({ kind: "bodyFace", face: { body, face: name } });
const sketchOf = (doc: HalfCubeDocument, id: string) => doc.timeline.find((f) => f.id === id) as SketchFeature;

describe("the projections in the document", () => {
  it("writes them into the sketch and leaves the field out when there are none", () => {
    const doc = faceSketchDocument(faceDisc());
    const entry: SketchProjection = { mode: "project", sources: [edge("b1", "f2:start:l1")], linked: true };
    const withOne = withProjections(doc, "f5", [entry]);
    expect(sketchOf(withOne, "f5").projections).toEqual([entry]);
    // The other steps are the same objects.
    expect(withOne.timeline[0]).toBe(doc.timeline[0]);
    const none = withProjections(withOne, "f5", []);
    expect("projections" in sketchOf(none, "f5")).toBe(false);
  });

  it("removes one source by its place, and an entry left without sources", () => {
    const list: SketchProjection[] = [
      { mode: "project", sources: [edge("b1", "a"), edge("b1", "b")], linked: true },
      { mode: "intersect", sources: [face("b1", "c")], linked: true },
    ];
    expect(removeSourceAt(list, 0, 1)).toEqual([{ mode: "project", sources: [edge("b1", "a")], linked: true }, list[1]]);
    expect(removeSourceAt(list, 1, 0)).toEqual([list[0]]);
    // Out of range: unchanged.
    expect(removeSourceAt(list, 2, 0)).toBe(list);
    expect(removeSourceAt(list, 0, 5)).toBe(list);
  });

  it("finds where a source is projected in a mode, and compares lists (absent is empty)", () => {
    const list: SketchProjection[] = [
      { mode: "intersect", sources: [edge("b1", "a")], linked: true },
      { mode: "project", sources: [face("b1", "x"), edge("b1", "a")], linked: true },
    ];
    expect(sourceIndex(list, "project", edge("b1", "a"))).toEqual({ projection: 1, source: 1 });
    expect(sourceIndex(list, "intersect", edge("b1", "a"))).toEqual({ projection: 0, source: 0 });
    expect(sourceIndex(list, "silhouette", edge("b1", "a"))).toBeNull();
    expect(sameProjections(undefined, [])).toBe(true);
    expect(sameProjections(list, [...list])).toBe(true);
    expect(sameProjections(list, [list[0]!])).toBe(false);
  });

  it("refuses a body made at or after the sketch", () => {
    const doc = faceSketchDocument(faceDisc());
    expect(projectionRefusal(doc, "f5", edge("b1", "f2:start:l1"))).toBeNull();
    expect(projectionRefusal(doc, "f5", { kind: "body", body: "b7" })).toBe("projectLate");
    // The box's own sketch comes before the box.
    expect(projectionRefusal(doc, "f1", { kind: "body", body: "b1" })).toBe("projectLate");
    // A mesh body is refused for what it is, not for its place in the timeline.
    const mesh = meshStep("f0", sum("a"), { body: "m1" });
    expect(projectionRefusal({ ...doc, timeline: [mesh, ...doc.timeline] }, "f5", { kind: "body", body: "m1" })).toBe("projectMesh");
  });
});

/** The top face's edges and a projected edge of the box (entry 0, source 0) ending at the face's corner p2, and a circle of source 1. */
function tagged(): ProjectedGeometry {
  return {
    points: [
      ...topFaceProjected.points,
      { id: "@vertex:b1/f2:start:p9", x: 60, y: -20, projection: 0, source: 0 },
      { id: "@center:b1/f2:end:c1", x: 30, y: 20, projection: 0, source: 1 },
    ],
    lines: [...topFaceProjected.lines, { id: "@edge:b1/f2:start:l9", p1: "@vertex:f2:end:p2", p2: "@vertex:b1/f2:start:p9", projection: 0, source: 0 }],
    circles: [{ id: "@edge:b1/f2:end:c1", center: "@center:b1/f2:end:c1", radius: 4, projection: 0, source: 1 }],
    arcs: [],
    ellipses: [{ id: "@edge:b1/@sil:f3:x#1", center: "@vertex:b1/f2:start:p9", majorAxis: { x: 0, y: 1 }, majorRadius: 8, minorRadius: 3, projection: 0, source: 0 }],
  };
}

/** A draft that records what it is asked for. */
function recordingDraft() {
  let n = 0;
  const points: { id: string; x: number; y: number }[] = [];
  const curves: { id: string; kind: string; refs: string[]; radius?: number }[] = [];
  const constraints: { kind: string; refs: string[] }[] = [];
  let rewritten: ReadonlyMap<string, string> | null = null;
  const draft: UnlinkDraft = {
    newPoint: (x, y) => {
      const id = `p${++n}`;
      points.push({ id, x, y });
      return id;
    },
    line: (p1, p2) => {
      const id = `l${++n}`;
      curves.push({ id, kind: "line", refs: [p1, p2] });
      return id;
    },
    circle: (center, radius) => {
      const id = `c${++n}`;
      curves.push({ id, kind: "circle", refs: [center], radius });
      return id;
    },
    arc: (center, start, end) => {
      const id = `r${++n}`;
      curves.push({ id, kind: "arc", refs: [center, start, end] });
      return id;
    },
    ellipse: (center, majorEnd, minorEnd) => {
      const id = `e${++n}`;
      curves.push({ id, kind: "ellipse", refs: [center, majorEnd, minorEnd] });
      return id;
    },
    ellipseArc: (center, majorEnd, minorEnd, start, end) => {
      const id = `u${++n}`;
      curves.push({ id, kind: "ellipseArc", refs: [center, majorEnd, minorEnd, start, end] });
      return id;
    },
    spline: (spec) => {
      const id = `n${++n}`;
      curves.push({ id, kind: "spline", refs: [...spec.poles] });
      return id;
    },
    constraint: (kind, refs) => {
      constraints.push({ kind, refs });
      return `k${++n}`;
    },
    rewriteRefs: (map) => {
      rewritten = map instanceof Map ? map : new Map(Object.entries(map));
    },
  };
  return { draft, points, curves, constraints, rewritten: () => rewritten };
}

describe("undoing the link of one source", () => {
  it("knows which projection a projected element came from; the face's own edges came from none", () => {
    const p = tagged();
    expect(projectionOf(p, "@edge:b1/f2:start:l9")).toEqual({ projection: 0, source: 0 });
    expect(projectionOf(p, "@center:b1/f2:end:c1")).toEqual({ projection: 0, source: 1 });
    expect(projectionOf(p, "@edge:f2:end:l1")).toBeNull();
    expect(projectionOf(p, "@vertex:f2:end:p2")).toBeNull();
    expect(projectionOf(p, "@edge:nothing")).toBeNull();
    expect(projectionOf(null, "@edge:b1/f2:start:l9")).toBeNull();
  });

  it("copies the curves of the source as own fixed geometry, keeps a shared corner projected and names the copies in the constraints", () => {
    const r = recordingDraft();
    const out = unlinkSource(r.draft, tagged(), 0, 0);
    // The line and the ellipse of source 0; the circle of source 1 stays projected.
    expect(r.curves.map((c) => c.kind)).toEqual(["line", "ellipse"]);
    const line = r.curves[0]!;
    const at = (id: string) => r.points.find((p) => p.id === id)!;
    expect(at(line.refs[0]!)).toMatchObject({ x: 60, y: 0 });
    expect(at(line.refs[1]!)).toMatchObject({ x: 60, y: -20 });
    // The ellipse: its centre is the line's end (one own point), the major end along +y, the minor end a quarter turn counter-clockwise.
    const ellipse = r.curves[1]!;
    expect(ellipse.refs[0]).toBe(line.refs[1]);
    expect(at(ellipse.refs[1]!)).toMatchObject({ x: 60, y: -12 });
    expect(at(ellipse.refs[2]!)).toMatchObject({ x: 57, y: -20 });
    // Every copied curve is held where it is, every point once: the ellipse is held as a whole (its centre is the line's end), so the line holds
    // only its other end (a "fix" on the line would hold the shared end a second time, which the solver refuses as redundant).
    expect(r.constraints).toEqual([
      { kind: "fix", refs: [ellipse.id] },
      { kind: "fix", refs: [line.refs[0]] },
    ]);
    // The corner p2 of the face stays projected (the face's edges use it); the end p9 goes with the source and is named by its copy.
    expect(Object.fromEntries(out.copies)).toEqual({
      "@edge:b1/f2:start:l9": line.id,
      "@vertex:b1/f2:start:p9": line.refs[1],
      "@edge:b1/@sil:f3:x#1": ellipse.id,
    });
    expect(r.rewritten()).toBe(out.copies);
    expect(out.projected.lines.map((l) => l.id)).toEqual(topFaceProjected.lines.map((l) => l.id));
    expect(out.projected.points.map((p) => p.id)).toEqual([...topFaceProjected.points.map((p) => p.id), "@center:b1/f2:end:c1"]);
    expect(out.projected.circles.map((c) => c.id)).toEqual(["@edge:b1/f2:end:c1"]);
    expect(out.projected.ellipses).toEqual([]);
  });

  /** The own points every "fix" of the recorded constraints holds, once per hold. */
  function heldBy(r: ReturnType<typeof recordingDraft>): string[] {
    const held: string[] = [];
    for (const c of r.constraints) {
      const id = c.refs[0]!;
      const curve = r.curves.find((x) => x.id === id);
      if (!curve) held.push(id);
      else if (curve.kind === "line") held.push(...curve.refs);
      else if (curve.kind === "circle") held.push(curve.refs[0]!);
      else if (curve.kind === "arc") held.push(...curve.refs);
      else held.push(curve.refs[0]!);
    }
    return held;
  }

  /** The outline of a body the way the engine gives it: four lines that share their four corners (a box seen from above). */
  function outline(): ProjectedGeometry {
    const corner = (n: number, x: number, y: number) => ({ id: `@vertex:b1/c${n}`, x, y, projection: 0, source: 0 });
    const edge = (n: number, a: number, b: number) => ({ id: `@edge:b1/@sil:l${n}`, p1: `@vertex:b1/c${a}`, p2: `@vertex:b1/c${b}`, projection: 0, source: 0 });
    return { ...EMPTY_PROJECTED, points: [corner(1, 0, 0), corner(2, 60, 0), corner(3, 60, 40), corner(4, 0, 40)], lines: [edge(1, 1, 2), edge(2, 2, 3), edge(3, 3, 4), edge(4, 4, 1)] };
  }

  it("holds every point of a whole-body outline once: the lines share their corners, so two lines hold all four and the others need nothing", () => {
    const r = recordingDraft();
    const out = unlinkSource(r.draft, outline(), 0, 0);
    expect(r.curves.map((c) => c.kind)).toEqual(["line", "line", "line", "line"]);
    expect(r.points).toHaveLength(4);
    const held = heldBy(r);
    expect(new Set(held).size).toBe(held.length);
    expect(new Set(held)).toEqual(new Set(r.points.map((p) => p.id)));
    expect(r.constraints).toEqual([
      { kind: "fix", refs: [r.curves[0]!.id] },
      { kind: "fix", refs: [r.curves[2]!.id] },
    ]);
    expect(out.projected.lines).toEqual([]);
    expect(out.projected.points).toEqual([]);
  });

  it("holds only the free end of a line whose other end is held (a triangle: one line, then one corner), and nothing for a line between two held points", () => {
    const corner = (n: number, x: number, y: number) => ({ id: `@vertex:b1/c${n}`, x, y, projection: 0, source: 0 });
    const line = (n: number, a: number, b: number) => ({ id: `@edge:b1/l${n}`, p1: `@vertex:b1/c${a}`, p2: `@vertex:b1/c${b}`, projection: 0, source: 0 });
    const p: ProjectedGeometry = { ...EMPTY_PROJECTED, points: [corner(1, 0, 0), corner(2, 10, 0), corner(3, 5, 8)], lines: [line(1, 1, 2), line(2, 2, 3), line(3, 3, 1)] };
    const r = recordingDraft();
    unlinkSource(r.draft, p, 0, 0);
    const [first, second] = r.curves;
    // The first line holds its two ends; the second holds its far corner as a point; the third has both ends held.
    expect(r.constraints).toEqual([
      { kind: "fix", refs: [first!.id] },
      { kind: "fix", refs: [second!.refs[1]] },
    ]);
    const held = heldBy(r);
    expect(new Set(held).size).toBe(held.length);
    expect(held).toHaveLength(3);
  });

  it("holds the arcs as a whole first and the lines only where their ends are free (a slot: two lines, two arcs, four shared ends)", () => {
    const corner = (n: number, x: number, y: number) => ({ id: `@vertex:b1/c${n}`, x, y, projection: 0, source: 0 });
    const centre = (n: number, x: number, y: number) => ({ id: `@center:b1/m${n}`, x, y, projection: 0, source: 0 });
    const p: ProjectedGeometry = {
      ...EMPTY_PROJECTED,
      points: [corner(1, 20, -10), corner(2, 20, 10), corner(3, -20, 10), corner(4, -20, -10), centre(1, 20, 0), centre(2, -20, 0)],
      lines: [
        { id: "@edge:b1/top", p1: "@vertex:b1/c2", p2: "@vertex:b1/c3", projection: 0, source: 0 },
        { id: "@edge:b1/bottom", p1: "@vertex:b1/c4", p2: "@vertex:b1/c1", projection: 0, source: 0 },
      ],
      arcs: [
        { id: "@edge:b1/right", center: "@center:b1/m1", start: "@vertex:b1/c1", end: "@vertex:b1/c2", radius: 10, projection: 0, source: 0 },
        { id: "@edge:b1/left", center: "@center:b1/m2", start: "@vertex:b1/c3", end: "@vertex:b1/c4", radius: 10, projection: 0, source: 0 },
      ],
    };
    const r = recordingDraft();
    unlinkSource(r.draft, p, 0, 0);
    // The two arcs hold their centres and ends; both lines run between held points and need nothing.
    expect(r.constraints.map((c) => r.curves.find((x) => x.id === c.refs[0])?.kind)).toEqual(["arc", "arc"]);
    const held = heldBy(r);
    expect(new Set(held).size).toBe(held.length);
    expect(held).toHaveLength(6);
  });

  it("gives an arc a point of its own where it meets an arc held before it (two discs overlapping), so no point is held twice", () => {
    const corner = (n: number, x: number, y: number) => ({ id: `@vertex:b1/c${n}`, x, y, projection: 0, source: 0 });
    const centre = (n: number, x: number, y: number) => ({ id: `@center:b1/m${n}`, x, y, projection: 0, source: 0 });
    const p: ProjectedGeometry = {
      ...EMPTY_PROJECTED,
      points: [corner(1, 6, -8), corner(2, 6, 8), centre(1, 0, 0), centre(2, 12, 0)],
      arcs: [
        { id: "@edge:b1/a", center: "@center:b1/m1", start: "@vertex:b1/c2", end: "@vertex:b1/c1", radius: 10, projection: 0, source: 0 },
        { id: "@edge:b1/b", center: "@center:b1/m2", start: "@vertex:b1/c1", end: "@vertex:b1/c2", radius: 10, projection: 0, source: 0 },
      ],
    };
    const r = recordingDraft();
    const out = unlinkSource(r.draft, p, 0, 0);
    const [a, b] = r.curves;
    // The first arc owns the two corners; the second has corners of its own at the same places.
    expect(b!.refs[1]).not.toBe(a!.refs[2]);
    expect(b!.refs[2]).not.toBe(a!.refs[1]);
    const at = (id: string) => r.points.find((q) => q.id === id)!;
    expect(at(b!.refs[1]!)).toMatchObject({ x: 6, y: -8 });
    expect(at(b!.refs[2]!)).toMatchObject({ x: 6, y: 8 });
    const held = heldBy(r);
    expect(new Set(held).size).toBe(held.length);
    // A constraint that named a corner names the first arc's point.
    expect(out.copies.get("@vertex:b1/c1")).toBe(a!.refs[2]);
  });

  it("copies a line named twice (the same two ends) once", () => {
    const p = outline();
    p.lines.push({ id: "@edge:b1/@sil:l1#2", p1: "@vertex:b1/c2", p2: "@vertex:b1/c1", projection: 0, source: 0 });
    const r = recordingDraft();
    const out = unlinkSource(r.draft, p, 0, 0);
    expect(r.curves).toHaveLength(4);
    expect(out.copies.get("@edge:b1/@sil:l1#2")).toBe(out.copies.get("@edge:b1/@sil:l1"));
  });

  it("copies a point that no curve of the source has (a crossing point) as a fixed point", () => {
    const p: ProjectedGeometry = { ...EMPTY_PROJECTED, points: [{ id: "@vertex:b1/@sec:f2:start:m2", x: 30, y: 0, projection: 2, source: 0 }] };
    const r = recordingDraft();
    const out = unlinkSource(r.draft, p, 2, 0);
    expect(r.points).toEqual([{ id: "p1", x: 30, y: 0 }]);
    expect(r.constraints).toEqual([{ kind: "fix", refs: ["p1"] }]);
    expect(Object.fromEntries(out.copies)).toEqual({ "@vertex:b1/@sec:f2:start:m2": "p1" });
    expect(out.projected.points).toEqual([]);
  });

  it("copies a clamped spline with its end points as its first and last poles", () => {
    const p: ProjectedGeometry = {
      ...EMPTY_PROJECTED,
      points: [
        { id: "@vertex:b1/@sil:f4:s#1:start", x: 0, y: 0, projection: 0, source: 0 },
        { id: "@vertex:b1/@sil:f4:s#1:end", x: 3, y: 0, projection: 0, source: 0 },
      ],
      splines: [
        {
          id: "@edge:b1/@sil:f4:s#1",
          degree: 2,
          poles: [{ x: 0, y: 0 }, { x: 1.5, y: 2 }, { x: 3, y: 0 }],
          knots: [0, 1],
          mults: [3, 3],
          start: "@vertex:b1/@sil:f4:s#1:start",
          end: "@vertex:b1/@sil:f4:s#1:end",
          projection: 0,
          source: 0,
        },
      ],
    };
    const r = recordingDraft();
    const out = unlinkSource(r.draft, p, 0, 0);
    expect(r.curves).toHaveLength(1);
    const spline = r.curves[0]!;
    expect(out.copies.get("@vertex:b1/@sil:f4:s#1:start")).toBe(spline.refs[0]);
    expect(out.copies.get("@vertex:b1/@sil:f4:s#1:end")).toBe(spline.refs[2]);
    expect(r.constraints).toEqual([{ kind: "fix", refs: [spline.id] }]);
  });

  it("refuses a rational spline: own splines have no weights, nothing is guessed", () => {
    const p: ProjectedGeometry = {
      ...EMPTY_PROJECTED,
      splines: [{ id: "@edge:b1/x", degree: 2, poles: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }], weights: [1, 0.7, 1], knots: [0, 1], mults: [3, 3], projection: 0, source: 0 }],
    };
    const r = recordingDraft();
    let error: unknown = null;
    try {
      unlinkSource(r.draft, p, 0, 0);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Invalid);
    expect((error as Invalid).code).toBe("unlinkRational");
    expect(r.curves).toEqual([]);
  });
});

describe("removing one source", () => {
  it("takes its curves and the points only it uses; the face's own corner stays, and so does the other source", () => {
    const p = tagged();
    // Source 0: the line l9 (from the face corner p2 to p9), the ellipse around p9, and p9 itself; the face corner p2 is the face's.
    expect([...idsOfSource(p, 0, 0)].sort()).toEqual(["@edge:b1/@sil:f3:x#1", "@edge:b1/f2:start:l9", "@vertex:b1/f2:start:p9"]);
    // Source 1: the circle and its centre.
    expect([...idsOfSource(p, 0, 1)].sort()).toEqual(["@center:b1/f2:end:c1", "@edge:b1/f2:end:c1"]);
    const rest = withoutProjected(p, idsOfSource(p, 0, 0));
    expect(rest.lines.map((l) => l.id)).toEqual(topFaceProjected.lines.map((l) => l.id));
    expect(rest.points.map((x) => x.id)).toEqual([...topFaceProjected.points.map((x) => x.id), "@center:b1/f2:end:c1"]);
    expect(rest.circles).toHaveLength(1);
    expect(rest.ellipses).toEqual([]);
    // Lists the input did not have stay absent.
    expect("splines" in rest).toBe(false);
  });

  it("keeps a point it shares with another source (named after the first one that uses it)", () => {
    const p: ProjectedGeometry = {
      ...EMPTY_PROJECTED,
      points: [
        { id: "@vertex:b1/v1", x: 0, y: 0, projection: 0, source: 0 },
        { id: "@vertex:b1/v2", x: 10, y: 0, projection: 0, source: 0 },
        { id: "@vertex:b1/v3", x: 10, y: 10, projection: 0, source: 1 },
      ],
      lines: [
        { id: "@edge:b1/e1", p1: "@vertex:b1/v1", p2: "@vertex:b1/v2", projection: 0, source: 0 },
        { id: "@edge:b1/e2", p1: "@vertex:b1/v2", p2: "@vertex:b1/v3", projection: 0, source: 1 },
      ],
    };
    expect([...idsOfSource(p, 0, 0)].sort()).toEqual(["@edge:b1/e1", "@vertex:b1/v1"]);
    expect([...idsOfSource(p, 0, 1)].sort()).toEqual(["@edge:b1/e2", "@vertex:b1/v3"]);
  });

  it("names the constraints and dimensions that refer to what goes", () => {
    const sketch = {
      points: [],
      lines: [],
      circles: [],
      constraints: [
        { id: "k1", kind: "coincident" as const, refs: ["q1", "@vertex:b1/f2:start:p9"] },
        { id: "k2", kind: "coincident" as const, refs: ["q2", "@vertex:f2:end:p2"] },
        { id: "d1", kind: "distance" as const, refs: ["q3", "@edge:b1/f2:start:l9"], value: { value: 5, unit: "mm" as const }, driving: true, label: { x: 0, y: 0 } },
      ],
    };
    expect([...constraintsOn(sketch, idsOfSource(tagged(), 0, 0))].sort()).toEqual(["d1", "k1"]);
  });
});

describe("where a sketch with projections lies", () => {
  const origin = (projections?: SketchProjection[]): SketchFeature => ({
    id: "f5",
    type: "sketch",
    name: "Skizze2",
    component: "root",
    visible: true,
    plane: { kind: "originPlane", plane: "xz" },
    sketch: { points: [], lines: [], circles: [], constraints: [] },
    ...(projections ? { projections } : {}),
  });
  const entry: SketchProjection = { mode: "intersect", sources: [{ kind: "body", body: "b1" }], linked: true };
  const projected: ProjectedGeometry = { ...EMPTY_PROJECTED, points: [{ id: "@vertex:b1/@sec:f2:start:m2", x: 30, y: 0, projection: 0, source: 0 }] };
  const step = (extra: Partial<StepStatus>): StepStatus[] => [{ featureId: "f5", state: "ok", cached: false, ms: 0, ...extra }];

  it("needs the engine's rebuild on an origin plane only with projections", () => {
    expect(sketchNeedsEngineState(origin())).toBe(false);
    expect(sketchNeedsEngineState(origin([]))).toBe(false);
    expect(sketchNeedsEngineState(origin([entry]))).toBe(true);
    expect(sketchNeedsEngineState(sketchOf(faceSketchDocument(faceDisc()), "f5"))).toBe(true);
  });

  it("takes the projected geometry of the rebuild on the origin plane's fixed frame and sends it with every solve", () => {
    const f = origin([entry]);
    expect(sketchPlaneState(f, null)).toEqual({ state: "pending" });
    const state = sketchPlaneState(f, step({ frame: originSketchFrame("xz"), projected }));
    expect(state).toEqual({ state: "resolved", frame: originSketchFrame("xz"), projected });
    if (state.state !== "resolved") throw new Error("resolved");
    expect(solvePlaneOf(f, state)).toEqual({ projected });
    // Without projections nothing goes with a solve, as always.
    const plain = sketchPlaneState(origin(), null);
    if (plain.state !== "resolved") throw new Error("resolved");
    expect(solvePlaneOf(origin(), plain)).toEqual({});
    expect(sketchPlaneKey(origin(), plain)).toBe("xz");
    expect(sketchPlaneKey(f, state)).not.toBe("xz");
  });

  it("opens a sketch whose projection failed the step without it, with the problem as its warning", () => {
    const problem = { code: "projected_too_many" as const, message: "too many" };
    const state = sketchPlaneState(origin([entry]), step({ state: "error", problem }));
    expect(state).toEqual({ state: "resolved", frame: originSketchFrame("xz"), projected: EMPTY_PROJECTED, warning: problem });
  });

  it("still sends the frame of a face sketch with projections, and its projected geometry with what they gave", () => {
    const f = { ...sketchOf(faceSketchDocument(faceDisc()), "f5"), projections: [entry] };
    const all = { ...topFaceProjected, points: [...topFaceProjected.points, ...projected.points] };
    const state = sketchPlaneState(f, step({ frame: topFaceFrame, projected: all }));
    if (state.state !== "resolved") throw new Error("resolved");
    expect(solvePlaneOf(f, state)).toEqual({ frame: topFaceFrame, projected: all });
  });
});
