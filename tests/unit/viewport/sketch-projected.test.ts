// Projected geometry of a sketch on a body face in the sketch layer and its tools: drawn in the line kind "projected", picked
// (an arc too, as its own hit kind), snapped to, usable as references of constraints and dimensions except the arc, never
// dragged; a constraint or dimension that lost its projected reference is drawn as a problem.
import { describe, expect, it } from "vitest";
import type { ProjectedGeometry } from "../../../app/src/document/types.ts";
import type { SketchDimensionView, SketchView } from "../../../app/src/model/editors.ts";
import { constraintFromSelection, refOfHit, refOfId } from "../../../app/src/screens/sketch/constraint-tool.ts";
import { drawTools } from "../../../app/src/screens/sketch/draw-registry.ts";
import { measureDimension, pointAt } from "../../../app/src/screens/sketch/measure.ts";
import { dragTargets, selectableId } from "../../../app/src/screens/sketch/select-tool.ts";
import { anchorOf } from "../../../app/src/screens/sketch/snap.ts";
import { hoverHit } from "../../../app/src/screens/sketch/tools.ts";
import { DEFAULT_FOV_Y, type Lens } from "../../../app/src/viewport/camera.ts";
import { dimensionGraphic, dimensionGraphics } from "../../../app/src/viewport/sketch/dimensions.ts";
import { frameOfView, makeProjector, viewLookingOnto } from "../../../app/src/viewport/sketch/frame.ts";
import { pickSketch, type PickContext } from "../../../app/src/viewport/sketch/pick.ts";
import { arcPasses, arcSweep, buildScene, curveLineKind, curvePolyline, curveSegments, sketchExtent } from "../../../app/src/viewport/sketch/scene.ts";
import { rectangleView } from "./sketch-fixtures.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 900, height: 600 };

/** The top face of a box 100 x 60 with a round hole (radius 10 at 70, 30) and a rounded corner (arc radius 10 around 90, 50). */
const projected: ProjectedGeometry = {
  points: [
    { id: "@vertex:f2:end:a", x: 0, y: 0 },
    { id: "@vertex:f2:end:b", x: 100, y: 0 },
    { id: "@vertex:f2:end:c", x: 100, y: 50 },
    { id: "@vertex:f2:end:d", x: 90, y: 60 },
    { id: "@vertex:f2:end:e", x: 0, y: 60 },
    { id: "@center:f2:end:r", x: 90, y: 50 },
    { id: "@center:f2:end:h", x: 70, y: 30 },
  ],
  lines: [
    { id: "@edge:f2:end:ab", p1: "@vertex:f2:end:a", p2: "@vertex:f2:end:b" },
    { id: "@edge:f2:end:bc", p1: "@vertex:f2:end:b", p2: "@vertex:f2:end:c" },
    { id: "@edge:f2:end:de", p1: "@vertex:f2:end:d", p2: "@vertex:f2:end:e" },
    { id: "@edge:f2:end:ea", p1: "@vertex:f2:end:e", p2: "@vertex:f2:end:a" },
  ],
  circles: [{ id: "@edge:f2:end:h", center: "@center:f2:end:h", radius: 10 }],
  arcs: [{ id: "@edge:f2:end:r", center: "@center:f2:end:r", start: "@vertex:f2:end:c", end: "@vertex:f2:end:d", radius: 10 }],
};

/** A face sketch with one own point (p9 at 20, 20) and the projected face. */
function faceView(over: Partial<SketchView> = {}): SketchView {
  const base = rectangleView({ withDimensions: false });
  return {
    ...base,
    plane: { kind: "bodyFace", face: { body: "b1", face: "f2:end" }, up: { x: 0, y: 1, z: 0 } },
    points: [{ id: "p9", x: 20, y: 20, state: "under" }],
    lines: [],
    circles: [],
    constraints: [],
    dimensions: [],
    profiles: [],
    projected,
    ...over,
  };
}

function context(view: SketchView): { ctx: PickContext; screen: (u: number, v: number) => { x: number; y: number } } {
  const frame = frameOfView(view);
  const looking = viewLookingOnto(frame, { target: [50, 30, 0], azimuth: 0, elevation: 0, distance: 220 }, [50, 30, 0]);
  const projector = makeProjector(looking, lens, frame);
  const scene = buildScene(view);
  return {
    ctx: { scene, dimensions: dimensionGraphics(view.dimensions, scene, projector.mmPerPx), profiles: view.profiles, projector },
    screen: (u, v) => projector.toScreen(u, v)!,
  };
}

describe("the scene of a sketch on a body face", () => {
  it("has the projected points, lines, circles and arcs as fixed geometry before the own one", () => {
    const scene = buildScene(faceView());
    expect(scene.points.map((p) => p.id)).toEqual([...projected.points.map((p) => p.id), "p9"]);
    expect(scene.pointById.get("@vertex:f2:end:a")).toMatchObject({ state: "full", projected: true });
    expect(scene.pointById.get("p9")?.projected).toBeUndefined();
    expect(scene.curveById.get("@edge:f2:end:ab")).toMatchObject({ type: "line", projected: true, a: [0, 0], b: [100, 0] });
    expect(scene.curveById.get("@edge:f2:end:h")).toMatchObject({ type: "circle", projected: true, c: [70, 30], r: 10 });
    const arc = scene.curveById.get("@edge:f2:end:r");
    expect(arc).toMatchObject({ type: "arc", projected: true, c: [90, 50], r: 10 });
    if (arc?.type !== "arc") return;
    expect(arc.start).toBeCloseTo(0, 12);
    expect(arc.end).toBeCloseTo(Math.PI / 2, 12);
  });

  it("draws every projected curve in the line kind projected, under the own geometry", () => {
    const view = faceView({ lines: [{ id: "l1", p1: "p9", p2: "p9", construction: false, state: "under" }] });
    const scene = buildScene(view);
    const segs = curveSegments(frameOfView(view), scene);
    expect(segs.map((s) => s.kind)).toEqual(["projected", "sketchUnder"]);
    expect(segs[0]!.curveIndexes).toHaveLength(6);
    expect(curveLineKind(true, "under", true)).toBe("projected");
    expect(curveLineKind(true, "under")).toBe("construction");
  });

  it("tessellates an arc only over its sweep, counter-clockwise from start to end", () => {
    const arc = buildScene(faceView()).curveById.get("@edge:f2:end:r")!;
    const pts = curvePolyline(arc);
    expect(pts[0]![0]).toBeCloseTo(100, 9);
    expect(pts[0]![1]).toBeCloseTo(50, 9);
    expect(pts.at(-1)![0]).toBeCloseTo(90, 9);
    expect(pts.at(-1)![1]).toBeCloseTo(60, 9);
    for (const [u, v] of pts) expect(u >= 90 - 1e-9 && v >= 50 - 1e-9).toBe(true);
  });

  it("frames an empty face sketch on the face: the extent covers the projected geometry", () => {
    const extent = sketchExtent(buildScene(faceView({ points: [] })));
    expect(extent).toEqual({ min: [0, 0], max: [100, 60] });
    // The arc adds its extreme point only where it passes one (here at 0 and 90 degrees: its end points).
    expect(sketchExtent(buildScene(faceView({ points: [], projected: { ...projected, lines: [], circles: [] } })))).toEqual({ min: [0, 0], max: [100, 60] });
  });

  it("knows which angles an arc passes", () => {
    expect(arcSweep(0, Math.PI / 2)).toBeCloseTo(Math.PI / 2, 12);
    expect(arcSweep(Math.PI / 2, 0)).toBeCloseTo((3 * Math.PI) / 2, 12);
    expect(arcSweep(1, 1)).toBeCloseTo(2 * Math.PI, 12);
    expect(arcPasses(0, Math.PI / 2, Math.PI / 4)).toBe(true);
    expect(arcPasses(0, Math.PI / 2, Math.PI)).toBe(false);
    expect(arcPasses(3, -3, Math.PI)).toBe(true);
    expect(arcPasses(3, -3, 0)).toBe(false);
  });
});

describe("picking and snapping projected geometry", () => {
  it("picks a projected corner, edge, circle and arc; the arc as its own hit kind", () => {
    const view = faceView();
    const { ctx, screen } = context(view);
    const corner = screen(100, 0);
    expect(pickSketch(ctx, corner.x + 1, corner.y)).toEqual({ kind: "point", id: "@vertex:f2:end:b" });
    const edge = screen(50, 0);
    expect(pickSketch(ctx, edge.x, edge.y + 2)).toMatchObject({ kind: "line", id: "@edge:f2:end:ab" });
    const rim = screen(60, 30);
    expect(pickSketch(ctx, rim.x + 1, rim.y)).toMatchObject({ kind: "circle", id: "@edge:f2:end:h" });
    const onArc = screen(90 + 10 * Math.SQRT1_2, 50 + 10 * Math.SQRT1_2);
    const hit = pickSketch(ctx, onArc.x + 1, onArc.y - 1);
    expect(hit).toMatchObject({ kind: "arc", id: "@edge:f2:end:r" });
    if (hit?.kind !== "arc") return;
    expect(Math.hypot(hit.u - 90, hit.v - 50)).toBeCloseTo(10, 6);
    // The part of the circle the arc does not run through is not the arc.
    const off = screen(80, 50);
    expect(pickSketch(ctx, off.x, off.y)).not.toMatchObject({ kind: "arc" });
  });

  it("snaps onto a projected point and curve; onto an arc the point is bound like to an own arc", () => {
    const view = faceView();
    const at: [number, number] = [0, 0];
    expect(anchorOf({ x: 0, y: 0, at, shift: false, hit: { kind: "point", id: "@center:f2:end:h" } }, view)).toEqual({
      kind: "point", input: { snap: "@center:f2:end:h" }, at: [70, 30], ref: "@center:f2:end:h",
    });
    expect(anchorOf({ x: 0, y: 0, at, shift: false, hit: { kind: "line", id: "@edge:f2:end:ab", u: 40, v: 0 } }, view)).toMatchObject({
      kind: "curve", input: { x: 40, y: 0, onCurve: "@edge:f2:end:ab" }, curve: "@edge:f2:end:ab",
    });
    expect(anchorOf({ x: 0, y: 0, at, shift: false, hit: { kind: "arc", id: "@edge:f2:end:r", u: 97, v: 57 } }, view)).toEqual({
      kind: "curve", input: { x: 97, y: 57, onCurve: "@edge:f2:end:r" }, at: [97, 57], curve: "@edge:f2:end:r",
    });
  });

  it("never drags projected geometry; a projected arc is not selected, an arc of the sketch itself is", () => {
    const view = faceView();
    expect(dragTargets({ kind: "point", id: "@vertex:f2:end:a" }, view)).toEqual([]);
    expect(dragTargets({ kind: "line", id: "@edge:f2:end:ab", u: 1, v: 0 }, view)).toEqual([]);
    expect(dragTargets({ kind: "point", id: "p9" }, view)).toEqual(["p9"]);
    expect(selectableId({ kind: "line", id: "@edge:f2:end:ab", u: 1, v: 0 })).toBe("@edge:f2:end:ab");
    expect(selectableId({ kind: "arc", id: "@edge:f2:end:r", u: 1, v: 0 })).toBeNull();
    // An arc of the sketch itself (an id r<n>) is a reference of constraints and dimensions, so it is selected.
    expect(selectableId({ kind: "arc", id: "r3", u: 1, v: 0 })).toBe("r3");
    expect(dragTargets({ kind: "arc", id: "@edge:f2:end:r", u: 1, v: 0 }, view)).toEqual([]);
  });

  it("highlights a projected arc under the pointer for the drawing tools, and with the view for dimensioning and constraining, never for selecting; an arc of the sketch for all", () => {
    const arc = { kind: "arc", id: "@edge:f2:end:r", u: 1, v: 0 } as const;
    // Every drawing tool of the registry (the three first ones and every tool a package adds), not a fixed list.
    const drawing = drawTools.filter((m) => m.draws).map((m) => m.id);
    for (const tool of ["line", "rectangle", "circle"] as const) expect(drawing).toContain(tool);
    for (const tool of drawing) expect(hoverHit(arc, tool), `${tool}`).toBe(arc);
    for (const tool of ["select", "dimension", "coincident", "parallel", "fix"] as const) expect(hoverHit(arc, tool), `${tool}`).toBeNull();
    // With the view, the tools that pick references show the projected arc (the engine takes it as a fixed arc); selecting still does not.
    for (const tool of ["dimension", "coincident", "parallel", "fix"] as const) expect(hoverHit(arc, tool, faceView()), `${tool}`).toBe(arc);
    expect(hoverHit(arc, "select", faceView())).toBeNull();
    const own = { kind: "arc", id: "r3", u: 1, v: 0 } as const;
    for (const tool of [...drawing, "select", "dimension", "coincident", "parallel", "fix"] as const) expect(hoverHit(own, tool), `${tool}`).toBe(own);
    // Everything else is highlighted as before, whatever the tool.
    const line = { kind: "line", id: "@edge:f2:end:ab", u: 1, v: 0 } as const;
    expect(hoverHit(line, "select")).toBe(line);
    expect(hoverHit(null, "select")).toBeNull();
  });
});

describe("projected geometry as references", () => {
  const view = faceView();

  it("names projected points, lines, circles and arcs (a projected arc is a fixed arc of the solver)", () => {
    expect(refOfId("@vertex:f2:end:a")).toEqual({ id: "@vertex:f2:end:a", kind: "point" });
    expect(refOfId("@center:f2:end:h")).toEqual({ id: "@center:f2:end:h", kind: "point" });
    expect(refOfId("@edge:f2:end:ab", view)).toEqual({ id: "@edge:f2:end:ab", kind: "line" });
    expect(refOfId("@edge:f2:end:h", view)).toEqual({ id: "@edge:f2:end:h", kind: "circle" });
    expect(refOfId("@edge:f2:end:r", view)).toEqual({ id: "@edge:f2:end:r", kind: "arc" });
    expect(refOfId("@edge:f2:end:ab")).toBeNull();
    expect(refOfHit({ kind: "arc", id: "@edge:f2:end:r", u: 0, v: 0 })).toEqual({ id: "@edge:f2:end:r", kind: "arc" });
  });

  it("ties own geometry to projected geometry, but makes no constraint of fixed geometry alone", () => {
    expect(constraintFromSelection("coincident", ["p9", "@vertex:f2:end:a"], view)).toEqual(["p9", "@vertex:f2:end:a"]);
    expect(constraintFromSelection("pointOnCurve", ["@edge:f2:end:h", "p9"], view)).toEqual(["p9", "@edge:f2:end:h"]);
    expect(constraintFromSelection("coincident", ["@vertex:f2:end:a", "@vertex:f2:end:b"], view)).toBeNull();
    expect(constraintFromSelection("horizontal", ["@edge:f2:end:ab"], view)).toBeNull();
    expect(constraintFromSelection("fix", ["@vertex:f2:end:a"], view)).toBeNull();
    expect(constraintFromSelection("parallel", ["@edge:f2:end:ab", "@axisU"], view)).toBeNull();
  });

  it("measures from projected points, lines and circles", () => {
    expect(pointAt(view, "@center:f2:end:h")).toEqual([70, 30]);
    expect(measureDimension(view, "diameter", ["@edge:f2:end:h"])).toBe(20);
    expect(measureDimension(view, "distance", ["@edge:f2:end:ab"])).toBeCloseTo(100, 9);
    expect(measureDimension(view, "distanceX", ["p9", "@vertex:f2:end:b"])).toBe(80);
  });

  it("draws a dimension whose projected reference was lost as a problem", () => {
    const scene = buildScene(view);
    const d: SketchDimensionView = { id: "d1", kind: "distanceX", refs: ["p9", "@vertex:f2:end:b"], value: { value: 80, unit: "mm" }, driving: true, label: { x: 60, y: -10 }, state: "ok" };
    expect(dimensionGraphic({ ...d, state: "ok" }, scene, 0.5)?.problem).toBe(false);
    expect(dimensionGraphic({ ...d, state: "lost" }, scene, 0.5)?.problem).toBe(true);
  });
});
