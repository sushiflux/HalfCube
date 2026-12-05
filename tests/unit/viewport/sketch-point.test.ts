// The points of finished sketches and the origin point as things a dialog can pick in the 3D view: where they lie
// in the world, which one is under the pointer, how they rank against other picks, and the references they turn into.
import { describe, expect, it } from "vitest";
import { DEFAULT_FOV_Y, worldToScreen, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import { isOriginPointStepId, ORIGIN_POINT_STEP_ID, originAxisOfRef, originPointOfRef } from "../../../app/src/viewport/construction.ts";
import { choosePick, type PickCandidate } from "../../../app/src/viewport/picking.ts";
import { sketchPointBuffer, sketchPointCandidate, sketchPointOfRef, sketchPointWorld, SKETCH_POINT_PICK_PX } from "../../../app/src/viewport/sketch-point.ts";
import { orderHits } from "../../../app/src/viewport/select-model.ts";
import { refKey, type EntityRef, type SketchData } from "../../../app/src/viewport/types.ts";
import { featureSketchData } from "../../../app/src/screens/main/view-bridge.ts";
import type { SketchFeature } from "../../../app/src/document/types.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1000, height: 600 };
const view: ViewState = { target: [0, 0, 0], azimuth: Math.PI / 4, elevation: 0.7, distance: 200 };

// A sketch on a plane that is turned and moved: u along +Y, v along +Z, one unit in front of the origin at x = 15.
const sketch: SketchData = {
  id: "s1",
  plane: { origin: [15, 0, 0], xAxis: [0, 1, 0], yAxis: [0, 0, 1] },
  entities: [],
  points: [{ id: "p1", at: [0, 0] }, { id: "p2", at: [20, 0] }, { id: "p3", at: [20, 10] }],
};

describe("the points of a finished sketch", () => {
  it("lie where the sketch plane carries them", () => {
    expect(sketchPointWorld(sketch, [20, 10])).toEqual([15, 20, 10]);
    expect(sketchPointWorld(sketch, [0, 0])).toEqual([15, 0, 0]);
  });

  it("are one xyz buffer with the ids in the same order, none for a sketch without points", () => {
    const b = sketchPointBuffer(sketch)!;
    expect(b.ids).toEqual(["p1", "p2", "p3"]);
    expect(Array.from(b.xyz)).toEqual([15, 0, 0, 15, 20, 0, 15, 20, 10]);
    expect(sketchPointBuffer({ ...sketch, points: [] })).toBeNull();
    expect(sketchPointBuffer({ id: "s", plane: sketch.plane, entities: [] })).toBeNull();
  });

  it("are picked when the pointer is within the pixel distance, the nearest one first", () => {
    const b = sketchPointBuffer(sketch)!;
    const s2 = worldToScreen(view, lens, [15, 20, 0])!;
    const hit = sketchPointCandidate([b], view, lens, s2.x + 3, s2.y - 2)!;
    expect(hit.ref).toEqual({ kind: "sketchPoint", sketchId: "s1", pointId: "p2" });
    expect(hit.distancePx).toBeLessThan(4);
    expect(hit.point).toEqual([15, 20, 0]);
    expect(sketchPointCandidate([b], view, lens, s2.x + SKETCH_POINT_PICK_PX + 5, s2.y)).toBeNull();
    expect(sketchPointCandidate([], view, lens, s2.x, s2.y)).toBeNull();
  });

  it("are picked from the nearest of several sketches", () => {
    const other: SketchData = { ...sketch, id: "s2", points: [{ id: "p9", at: [20, 1] }] };
    const buffers = [sketchPointBuffer(sketch)!, sketchPointBuffer(other)!];
    const s = worldToScreen(view, lens, sketchPointWorld(other, [20, 1]))!;
    expect(sketchPointCandidate(buffers, view, lens, s.x, s.y)!.ref).toEqual({ kind: "sketchPoint", sketchId: "s2", pointId: "p9" });
  });

  it("turn into the document's reference", () => {
    expect(sketchPointOfRef({ kind: "sketchPoint", sketchId: "s1", pointId: "p3" })).toEqual({ kind: "sketchPoint", sketch: "s1", point: "p3" });
    expect(sketchPointOfRef({ kind: "sketch", sketchId: "s1", entityId: 3 })).toBeNull();
    expect(sketchPointOfRef(null)).toBeNull();
  });

  it("have their own key, apart from the sketch's lines", () => {
    expect(refKey({ kind: "sketchPoint", sketchId: "s1", pointId: "p3" })).toBe("sketchPoint:s1:p3");
    expect(refKey({ kind: "sketchPoint", sketchId: "s1", pointId: "p3" })).not.toBe(refKey({ kind: "sketch", sketchId: "s1", entityId: 3 }));
  });

  it("come from the document's sketch with every point of it", () => {
    const feature = {
      id: "s5", type: "sketch", name: "Skizze", visible: true, component: "c", plane: { kind: "originPlane", plane: "xy" },
      sketch: { points: [{ id: "p1", x: 1, y: 2 }, { id: "p2", x: 3, y: 4 }], lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }], circles: [], constraints: [] },
    } as unknown as SketchFeature;
    expect(featureSketchData(feature).points).toEqual([{ id: "p1", at: [1, 2] }, { id: "p2", at: [3, 4] }]);
    const empty = { ...feature, sketch: { points: [], lines: [], circles: [], constraints: [] } } as unknown as SketchFeature;
    expect(featureSketchData(empty).points).toBeUndefined();
  });
});

describe("picking order", () => {
  const at = (ref: EntityRef, depth = 100, distancePx = 2): PickCandidate => ({ ref, point: [0, 0, 0], depth, distancePx });
  const point = at({ kind: "sketchPoint", sketchId: "s1", pointId: "p1" });
  const line = at({ kind: "sketch", sketchId: "s1", entityId: 1 });
  const face = at({ kind: "face", bodyId: "b", faceId: 1 }, 100, 0);

  it("a sketch point wins over the sketch line that ends in it and over a face", () => {
    expect(choosePick({ sketchPoint: point, sketch: line, edge: null, face, plane: null }, 0.1)).toBe(point);
  });

  it("a corner of a body and a construction point still win over a sketch point", () => {
    const vertex = at({ kind: "vertex", bodyId: "b", vertexId: 0 });
    const construction = at({ kind: "construction", stepId: "pt" });
    expect(choosePick({ vertex, sketchPoint: point, sketch: null, edge: null, face: null, plane: null }, 0.1)).toBe(vertex);
    expect(choosePick({ constructionPoint: construction, sketchPoint: point, sketch: null, edge: null, face: null, plane: null }, 0.1)).toBe(construction);
  });

  it("a sketch point behind a solid is not picked", () => {
    const behind = at({ kind: "sketchPoint", sketchId: "s1", pointId: "p1" }, 150);
    expect(choosePick({ sketchPoint: behind, sketch: null, edge: null, face: null, plane: null }, 0.1, 100)).toBeNull();
  });

  it("comes before the lines in a stack of hits", () => {
    const ordered = orderHits([{ ...line, hidden: false }, { ...point, hidden: false }], 0.1);
    expect(ordered[0]!.ref.kind).toBe("sketchPoint");
  });
});

describe("the origin point as a pick", () => {
  it("has the reserved id origin:point, apart from the origin axes", () => {
    expect(ORIGIN_POINT_STEP_ID).toBe("origin:point");
    expect(isOriginPointStepId("origin:point")).toBe(true);
    expect(isOriginPointStepId("origin:x")).toBe(false);
    expect(isOriginPointStepId("f3")).toBe(false);
  });

  it("turns into the document's reference, and is not an origin axis", () => {
    const ref: EntityRef = { kind: "construction", stepId: "origin:point" };
    expect(originPointOfRef(ref)).toEqual({ kind: "originPoint" });
    expect(originAxisOfRef(ref)).toBeNull();
    expect(originPointOfRef({ kind: "construction", stepId: "origin:x" })).toBeNull();
    expect(originPointOfRef({ kind: "plane", plane: "xy" })).toBeNull();
    expect(originPointOfRef(null)).toBeNull();
  });
});
