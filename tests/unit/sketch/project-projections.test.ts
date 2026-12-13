// Projections of a sketch in the app: how picks with "Projizieren" and "Schnittmenge" change the stored choice, what a
// projected id says about its origin, and that a projected arc, ellipse, elliptical arc or spline the engine keeps out of the solver is no
// reference of constraints (drawn and snapped to, never bound), while the ones it takes are bound like own curves.
import { describe, expect, it } from "vitest";
import type { ProjectionSource, SketchProjection } from "../../../app/src/document/types.ts";
import type { ProjectedGeometry } from "../../../app/src/engine/generated/protocol.ts";
import type { SketchView } from "../../../app/src/model/index.ts";
import { refOfHit } from "../../../app/src/screens/sketch/constraint-tool.ts";
import { addSources, modeFor, projectedOrigin, removeBody, removeSource, sourceKey } from "../../../app/src/screens/sketch/project/projections.ts";
import { isProjectedArcKind, isProjectedNonReference } from "../../../app/src/screens/sketch/project/reference.ts";
import { selectableId } from "../../../app/src/screens/sketch/select-tool.ts";
import { anchorOf } from "../../../app/src/screens/sketch/snap.ts";
import type { Pointer } from "../../../app/src/screens/sketch/tool.ts";
import { hoverHit } from "../../../app/src/screens/sketch/tools.ts";
import { buildScene } from "../../../app/src/viewport/sketch/scene.ts";
import { rectangleView } from "../viewport/sketch-fixtures.ts";

const edge = (body: string, name: string): ProjectionSource => ({ kind: "bodyEdge", edge: { body, edge: name } });
const face = (body: string, name: string): ProjectionSource => ({ kind: "bodyFace", face: { body, face: name } });
const body = (id: string): ProjectionSource => ({ kind: "body", body: id });

describe("the stored projections", () => {
  it("Projizieren takes edges and faces as they are and a whole body as its outline; Schnittmenge always cuts", () => {
    expect(modeFor("project", edge("b1", "e1"))).toBe("project");
    expect(modeFor("project", face("b1", "f1"))).toBe("project");
    expect(modeFor("project", body("b1"))).toBe("silhouette");
    expect(modeFor("intersect", edge("b1", "e1"))).toBe("intersect");
    expect(modeFor("intersect", body("b1"))).toBe("intersect");
  });

  it("new sources join the linked entry of their mode, a source picked again changes nothing", () => {
    const one = addSources([], "project", [edge("b1", "e1"), body("b2")]);
    expect(one).toEqual([
      { mode: "project", sources: [edge("b1", "e1")], linked: true },
      { mode: "silhouette", sources: [body("b2")], linked: true },
    ]);
    const two = addSources(one, "project", [face("b1", "f3"), edge("b1", "e1")]);
    expect(two[0]!.sources).toEqual([edge("b1", "e1"), face("b1", "f3")]);
    expect(addSources(two, "project", [edge("b1", "e1")])).toBe(two);
    // The same edge for the section is another projection.
    expect(addSources(two, "intersect", [edge("b1", "e1")]).at(-1)).toEqual({ mode: "intersect", sources: [edge("b1", "e1")], linked: true });
    // The input is never changed.
    expect(one[0]!.sources).toHaveLength(1);
  });

  it("an entry whose link was undone takes no new sources", () => {
    const unlinked: SketchProjection[] = [{ mode: "project", sources: [edge("b1", "e1")], linked: false }];
    expect(addSources(unlinked, "project", [edge("b1", "e2")])).toEqual([...unlinked, { mode: "project", sources: [edge("b1", "e2")], linked: true }]);
  });

  it("removing a source or a body drops entries left empty", () => {
    const all = addSources([], "project", [edge("b1", "e1"), face("b2", "f1"), body("b1")]);
    expect(removeSource(all, edge("b1", "e1"))).toEqual([
      { mode: "project", sources: [face("b2", "f1")], linked: true },
      { mode: "silhouette", sources: [body("b1")], linked: true },
    ]);
    expect(removeSource(all, edge("b9", "e1"))).toBe(all);
    expect(removeBody(all, "b1")).toEqual([{ mode: "project", sources: [face("b2", "f1")], linked: true }]);
    expect(removeBody(all, "b9")).toBe(all);
    expect(sourceKey(edge("b1", "f1"))).not.toBe(sourceKey(face("b1", "f1")));
  });
});

describe("what a projected id says", () => {
  it("a projected edge, its ends and centre, a body vertex", () => {
    expect(projectedOrigin("@edge:b1/f2:end:ab")).toEqual({ role: "curve", body: "b1", from: "edge", name: "f2:end:ab" });
    expect(projectedOrigin("@center:b1/f2:end:c1")).toEqual({ role: "centre", body: "b1", from: "edge", name: "f2:end:c1" });
    expect(projectedOrigin("@vertex:b1/f2:end:ab:start")).toEqual({ role: "end", body: "b1", from: "edge", name: "f2:end:ab" });
    expect(projectedOrigin("@vertex:b1/v:f2:end:a")).toEqual({ role: "vertex", body: "b1", from: "vertex", name: "v:f2:end:a" });
  });

  it("pieces of an outline and of a section, with their numbers", () => {
    expect(projectedOrigin("@edge:b1/@sil:f1:side")).toEqual({ role: "curve", body: "b1", from: "outline", name: "f1:side" });
    expect(projectedOrigin("@edge:b1/@sil:f1:side#2")).toEqual({ role: "curve", body: "b1", from: "outline", name: "f1:side", piece: 2 });
    expect(projectedOrigin("@vertex:b1/@sec:f1:top#1:end")).toEqual({ role: "end", body: "b1", from: "section", name: "f1:top", piece: 1 });
    expect(projectedOrigin("@vertex:b1/@sec:e4")).toEqual({ role: "end", body: "b1", from: "section", name: "e4" });
  });

  it("the edges of the face a sketch lies on and own ids are no projection", () => {
    expect(projectedOrigin("@edge:f2:end:ab")).toBeNull();
    expect(projectedOrigin("@edge:f2:end:c1/1~2")).toBeNull();
    expect(projectedOrigin("l1")).toBeNull();
  });
});

describe("projected curves that are no reference of constraints", () => {
  // A projected arc and an ellipse the solver takes, a rational spline and an ellipse whose radii nearly meet that it keeps out.
  const projected: ProjectedGeometry = {
    points: [],
    lines: [],
    circles: [],
    arcs: [{ id: "@edge:b1/@sil:f1", center: "@center:b1/c", start: "@vertex:b1/s", end: "@vertex:b1/e", radius: 5 }],
    ellipses: [
      { id: "@edge:b1/e3", center: "@center:b1/c", majorAxis: { x: 1, y: 0 }, majorRadius: 8, minorRadius: 4 },
      { id: "@edge:b1/e4", center: "@center:b1/c", majorAxis: { x: 1, y: 0 }, majorRadius: 8, minorRadius: 8 - 1e-7 },
    ],
    splines: [
      {
        id: "@edge:b1/@sil:f2",
        degree: 3,
        poles: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 0 }],
        weights: [1, 2, 2, 1],
        knots: [0, 1],
        mults: [4, 4],
        start: "@vertex:b1/s",
        end: "@vertex:b1/e",
      },
    ],
  };
  const view = { points: [], projected } as unknown as SketchView;
  const bare = { points: [], projected: undefined } as unknown as SketchView;
  const pointer = (over: Partial<Pointer>): Pointer => ({ x: 0, y: 0, at: [1, 2], hit: null, shift: false, ...over });

  it("only the projected arcs, ellipses, elliptical arcs and splines are asked; of those the ones the engine keeps out of the solver are no reference", () => {
    for (const kind of ["arc", "ellipse", "ellipseArc", "spline"]) {
      expect(isProjectedArcKind(kind, "@edge:b1/@sil:f1")).toBe(true);
      expect(isProjectedArcKind(kind, "e1")).toBe(false);
      expect(isProjectedNonReference(kind, "e1", projected)).toBe(false);
    }
    expect(isProjectedNonReference("arc", "@edge:b1/@sil:f1", projected)).toBe(false);
    expect(isProjectedNonReference("ellipse", "@edge:b1/e3", projected)).toBe(false);
    expect(isProjectedNonReference("ellipse", "@edge:b1/e4", projected)).toBe(true);
    expect(isProjectedNonReference("spline", "@edge:b1/@sil:f2", projected)).toBe(true);
    // A projected id the sketch does not know is none either.
    expect(isProjectedNonReference("arc", "@edge:b1/@sil:f1", undefined)).toBe(true);
    expect(isProjectedNonReference("line", "@edge:b1/e1", projected)).toBe(false);
    expect(isProjectedNonReference("circle", "@edge:b1/e1", projected)).toBe(false);
  });

  it("a click on a projected arc or ellipse the solver takes binds the point to it like an own curve; on one it keeps out, the point is placed free", () => {
    expect(anchorOf(pointer({ hit: { kind: "arc", id: "@edge:b1/@sil:f1", u: 4, v: 5 } }), view)).toEqual({ kind: "curve", input: { x: 4, y: 5, onCurve: "@edge:b1/@sil:f1" }, at: [4, 5], curve: "@edge:b1/@sil:f1" });
    expect(anchorOf(pointer({ hit: { kind: "ellipse", id: "@edge:b1/e3", u: 4, v: 5 } }), view)).toMatchObject({ kind: "curve", curve: "@edge:b1/e3" });
    expect(anchorOf(pointer({ hit: { kind: "ellipse", id: "@edge:b1/e4", u: 4, v: 5 } }), view)).toEqual({ kind: "free", input: { x: 4, y: 5 }, at: [4, 5] });
    expect(anchorOf(pointer({ hit: { kind: "spline", id: "@edge:b1/@sil:f2", u: 4, v: 5 } }), view)).toMatchObject({ kind: "free" });
    // Own curves and projected lines are bound as before.
    expect(anchorOf(pointer({ hit: { kind: "ellipse", id: "e1", u: 4, v: 5 } }), bare)).toMatchObject({ kind: "curve", curve: "e1" });
    expect(anchorOf(pointer({ hit: { kind: "line", id: "@edge:b1/e2", u: 4, v: 5 } }), bare)).toMatchObject({ kind: "curve", curve: "@edge:b1/e2" });
  });

  it("a snap point of a projected arc binds like one of an own arc; on a curve the solver does not take it is only a position", () => {
    const marks = [{ u: 7, v: 8 }];
    expect(anchorOf(pointer({ fraction: { curve: "@edge:b1/@sil:f1", kind: "arc", marks, active: marks[0]! } }), view)).toEqual({ kind: "curve", input: { x: 7, y: 8, onCurve: "@edge:b1/@sil:f1" }, at: [7, 8], curve: "@edge:b1/@sil:f1" });
    expect(anchorOf(pointer({ fraction: { curve: "@edge:b1/e4", kind: "ellipse", marks, active: marks[0]! } }), view)).toEqual({ kind: "mark", input: { x: 7, y: 8 }, at: [7, 8] });
  });

  it("no constraint, selection or highlight outside the drawing tools takes them", () => {
    const hit = { kind: "ellipseArc", id: "@edge:b1/e3", u: 0, v: 0 } as const;
    expect(refOfHit(hit)).toBeNull();
    expect(selectableId(hit)).toBeNull();
    expect(hoverHit(hit, "select")).toBeNull();
    expect(hoverHit(hit, "line")).toBe(hit);
    expect(refOfHit({ kind: "spline", id: "n1", u: 0, v: 0 })).toEqual({ id: "n1", kind: "spline" });
    expect(selectableId({ kind: "spline", id: "n1", u: 0, v: 0 })).toBe("n1");
  });

  it("the offset tool highlights a projected arc the solver takes, selecting never does", () => {
    const arc = { kind: "arc", id: "@edge:b1/@sil:f1", u: 0, v: 0 } as const;
    const rational = { kind: "spline", id: "@edge:b1/@sil:f2", u: 0, v: 0 } as const;
    expect(hoverHit(arc, "offset", view)).toBe(arc);
    expect(hoverHit(arc, "offset")).toBeNull();
    expect(hoverHit(arc, "select", view)).toBeNull();
    expect(hoverHit(rational, "offset", view)).toBeNull();
  });
});

describe("projected ellipses, elliptical arcs and splines in the sketch layer", () => {
  it("are drawn as fixed geometry in the line kind of projected geometry; a rational spline is left out", () => {
    const base = rectangleView({ withDimensions: false });
    const view: SketchView = {
      ...base,
      projected: {
        points: [
          { id: "@center:b1/e1", x: 10, y: 20 },
          { id: "@vertex:b1/e2:start", x: 34, y: 20 },
          { id: "@vertex:b1/e2:end", x: 10, y: 32 },
        ],
        lines: [],
        circles: [],
        arcs: [],
        ellipses: [{ id: "@edge:b1/e1", center: "@center:b1/e1", majorAxis: { x: 0, y: 1 }, majorRadius: 8, minorRadius: 4 }],
        ellipseArcs: [{ id: "@edge:b1/e2", center: "@center:b1/e1", start: "@vertex:b1/e2:start", end: "@vertex:b1/e2:end", majorAxis: { x: 1, y: 0 }, majorRadius: 24, minorRadius: 12 }],
        splines: [
          { id: "@edge:b1/@sil:f3", degree: 2, poles: [{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 0 }], knots: [0, 1], mults: [3, 3] },
          { id: "@edge:b1/@sil:f4", degree: 2, poles: [{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 0 }], weights: [1, 0.7, 1], knots: [0, 1], mults: [3, 3] },
        ],
      },
    };
    const scene = buildScene(view);
    expect(scene.curveById.get("@edge:b1/e1")).toMatchObject({ type: "ellipse", projected: true, c: [10, 20], a: 8, b: 4, angle: Math.PI / 2 });
    const arc = scene.curveById.get("@edge:b1/e2");
    expect(arc).toMatchObject({ type: "ellipseArc", projected: true, c: [10, 20], a: 24, b: 12, angle: 0 });
    if (arc?.type !== "ellipseArc") throw new Error("no elliptical arc");
    expect(arc.start).toBeCloseTo(0, 12);
    expect(arc.end).toBeCloseTo(Math.PI / 2, 12);
    expect(scene.curveById.get("@edge:b1/@sil:f3")).toMatchObject({ type: "spline", projected: true, degree: 2, knots: [0, 1], mults: [3, 3], periodic: false });
    expect(scene.curveById.has("@edge:b1/@sil:f4")).toBe(false);
  });
});
