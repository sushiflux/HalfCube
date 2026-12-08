// Picking the corners of a body and the construction geometry the host registers: the pixel distance (fixed, never from the zoom), the order
// (corner, line, surface), the corner's own line of sight, the filter, the hit stack and the pickable construction items.
import { describe, expect, it } from "vitest";
import { boxBody } from "../../../app/src/dev/viewport-sample.ts";
import { cameraBasis, DEFAULT_FOV_Y, screenRay, worldToScreen, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import { bodyEdgeSegments } from "../../../app/src/viewport/geometry.ts";
import { constructionCandidates, constructionHits, CONSTRUCTION_AXIS_PICK_PX, type ConstructionPickable } from "../../../app/src/viewport/construction-pick.ts";
import { dot, type Vec3 } from "../../../app/src/viewport/math.ts";
import { choosePick, nearestPoint, nearestSegment, nearPoints, rayMesh, VERTEX_PICK_PX, type PickCandidate } from "../../../app/src/viewport/picking.ts";
import { ALL_SELECT_FILTERS, countSelection, filteredRef, orderHits, selectFilterKeys, toggleFilter, type HitEntry } from "../../../app/src/viewport/select-model.ts";
import { allPickKinds, refKey, type EntityRef } from "../../../app/src/viewport/types.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1000, height: 600 };
const home: ViewState = { target: [0, 0, 10], azimuth: Math.PI / 4, elevation: 0.6, distance: 220 };

const MIN: Vec3 = [-40, -25, 0];
const MAX: Vec3 = [40, 25, 20];
const box = boxBody("box", MIN, MAX);
const corners: Vec3[] = [];
for (const x of [MIN[0], MAX[0]]) for (const y of [MIN[1], MAX[1]]) for (const z of [MIN[2], MAX[2]]) corners.push([x, y, z]);
const cornerBuffer = Float32Array.from(corners.flat());

const screenOf = (p: Vec3, view: ViewState = home) => worldToScreen(view, lens, p)!;

describe("the corner nearest to the pointer", () => {
  it("is the corner within the pixel distance, with its index, place, depth and screen position", () => {
    const target: Vec3 = [40, 25, 20];
    const s = screenOf(target);
    const hit = nearestPoint(home, lens, cornerBuffer, s.x + 3, s.y - 2, VERTEX_PICK_PX)!;
    expect(hit.index).toBe(corners.findIndex((c) => c[0] === 40 && c[1] === 25 && c[2] === 20));
    expect(hit.point).toEqual(target);
    expect(hit.distancePx).toBeCloseTo(Math.hypot(3, 2), 6);
    expect(hit.depth).toBeCloseTo(s.depth, 9);
    expect(hit.screen.x).toBeCloseTo(s.x, 9);
    expect(hit.screen.y).toBeCloseTo(s.y, 9);
  });

  it("is nothing when the pointer is farther than the distance, and the nearest of two corners that are both near", () => {
    const s = screenOf([40, 25, 20]);
    expect(nearestPoint(home, lens, cornerBuffer, s.x + VERTEX_PICK_PX + 3, s.y, VERTEX_PICK_PX)).toBeNull();
    const a = screenOf([0, 0, 0]);
    const b = screenOf([1, 0, 0]);
    const two = Float32Array.from([0, 0, 0, 1, 0, 0]);
    // The pointer is a little beyond the second point on the line through both.
    const px = b.x + (b.x - a.x) * 0.5, py = b.y + (b.y - a.y) * 0.5;
    const hits = nearPoints(home, lens, two, px, py, 30);
    expect(hits.map((h) => h.index)).toEqual([1, 0]);
    expect(hits[0]!.distancePx).toBeLessThan(hits[1]!.distancePx);
    expect(nearestPoint(home, lens, two, px, py, 30)?.index).toBe(1);
  });

  it("keeps the same pixel distance at every zoom: the tolerance is never taken from the view's scale", () => {
    // One point alone (at a great distance the corners of the box would be one point on the screen).
    const target: Vec3 = [-40, -25, 20];
    const alone = Float32Array.from(target);
    for (const distance of [20, 220, 5000]) {
      const view: ViewState = { ...home, distance };
      const s = screenOf(target, view);
      // Just inside and just outside the fixed distance, whatever the zoom is.
      expect(nearestPoint(view, lens, alone, s.x + VERTEX_PICK_PX - 0.5, s.y, VERTEX_PICK_PX), `inside at ${distance}`).not.toBeNull();
      expect(nearestPoint(view, lens, alone, s.x + VERTEX_PICK_PX + 0.5, s.y, VERTEX_PICK_PX), `outside at ${distance}`).toBeNull();
    }
  });

  it("skips points on or behind the camera plane", () => {
    const basis = cameraBasis(home);
    const behind: Vec3 = [basis.eye[0] - basis.forward[0] * 10, basis.eye[1] - basis.forward[1] * 10, basis.eye[2] - basis.forward[2] * 10];
    expect(nearPoints(home, lens, Float32Array.from(behind), 500, 300, 1e6)).toEqual([]);
  });

  it("is a bit wider than an edge's distance, so a corner wins where edges meet", () => {
    expect(VERTEX_PICK_PX).toBeGreaterThan(5);
  });
});

describe("a corner on the corner's own line of sight", () => {
  // The rule of the viewport: the corner is hidden when a solid is in front of it on the line through the corner's screen position, not the pointer's.
  const hiddenOnOwnLine = (c: Vec3): boolean => {
    const s = screenOf(c);
    const basis = cameraBasis(home);
    const ray = screenRay(home, lens, s.x, s.y, basis);
    const hit = rayMesh(ray, box.positions, box.indices);
    return hit !== null && hit.t * dot(ray.dir, basis.forward) < s.depth - 0.5;
  };

  it("seven corners of a box seen from above and from a corner are visible and the one behind the box is not", () => {
    expect(corners.filter((c) => !hiddenOnOwnLine(c))).toHaveLength(7);
    // The hidden one is the far bottom corner, the one opposite the near top corner.
    expect(hiddenOnOwnLine([-40, 25, 0])).toBe(true);
  });

  it("a visible corner is not taken for hidden by a face that tilts towards the camera under a pointer a few pixels away", () => {
    const far: Vec3 = [-40, 25, 20];
    const s = screenOf(far);
    const basis = cameraBasis(home);
    // The pointer is inside the top face, towards the near side.
    const pointer = { x: s.x + 6, y: s.y + 6 };
    const pointerHit = rayMesh(screenRay(home, lens, pointer.x, pointer.y, basis), box.positions, box.indices);
    expect(pointerHit).not.toBeNull();
    // Along the pointer's line the top face is nearer than the corner (so the pointer's line would call the corner hidden) ...
    const pointerRay = screenRay(home, lens, pointer.x, pointer.y, basis);
    expect(pointerHit!.t * dot(pointerRay.dir, basis.forward)).toBeLessThan(s.depth - 0.05);
    // ... and along the corner's own line nothing is in front of it.
    expect(hiddenOnOwnLine(far)).toBe(false);
  });
});

describe("corner, edge, face: what a click takes", () => {
  const edges = bodyEdgeSegments(box.edges!);
  const cand = (kind: "vertex" | "edge" | "face", depth: number, distancePx = 0): PickCandidate => ({
    ref: kind === "vertex" ? { kind, bodyId: "box", vertexId: 0 } : kind === "edge" ? { kind, bodyId: "box", edgeId: 0 } : { kind, bodyId: "box", faceId: 0 },
    point: [0, 0, 0], depth, distancePx,
  });

  it("at a corner both the corner and the edges of it are near; the corner is what is taken", () => {
    const corner: Vec3 = [40, 25, 20];
    const s = screenOf(corner);
    const px = s.x + 2, py = s.y + 2;
    expect(nearestSegment(home, lens, edges, px, py, 5)).not.toBeNull();
    const vertex = nearestPoint(home, lens, cornerBuffer, px, py, VERTEX_PICK_PX)!;
    const chosen = choosePick({ vertex: { ref: { kind: "vertex", bodyId: "box", vertexId: vertex.index }, point: vertex.point, depth: vertex.depth, distancePx: vertex.distancePx }, sketch: null, edge: cand("edge", vertex.depth), face: cand("face", vertex.depth), plane: null }, 0.5);
    expect(chosen?.ref).toEqual({ kind: "vertex", bodyId: "box", vertexId: vertex.index });
  });

  it("along an edge, away from its ends, the edge is taken", () => {
    const mid: Vec3 = [40, -25, 10];
    const s = screenOf(mid);
    expect(nearestPoint(home, lens, cornerBuffer, s.x + 1, s.y, VERTEX_PICK_PX)).toBeNull();
    expect(nearestSegment(home, lens, edges, s.x + 1, s.y, 5)).not.toBeNull();
  });
});

describe("the filter of corners", () => {
  it("is one of the filters, on at the start, and lets a corner through only while it is on", () => {
    expect(selectFilterKeys).toContain("vertex");
    expect(ALL_SELECT_FILTERS.vertex).toBe(true);
    const ref: EntityRef = { kind: "vertex", bodyId: "b", vertexId: 3 };
    expect(filteredRef(ALL_SELECT_FILTERS, ref, () => null)).toEqual(ref);
    expect(filteredRef(toggleFilter(ALL_SELECT_FILTERS, "vertex"), ref, () => null)).toBeNull();
    // The filters of faces, bodies and edges do not decide about corners.
    expect(filteredRef({ ...ALL_SELECT_FILTERS, vertex: true, edge: false, face: false, body: false }, ref, () => null)).toEqual(ref);
  });

  it("construction geometry belongs to the filter 'Skizze, Konstruktion'", () => {
    const ref: EntityRef = { kind: "construction", stepId: "k1" };
    expect(filteredRef(ALL_SELECT_FILTERS, ref, () => null)).toEqual(ref);
    expect(filteredRef({ ...ALL_SELECT_FILTERS, sketch: false }, ref, () => null)).toBeNull();
  });

  it("corners are counted as their own kind and have their own key", () => {
    const refs: EntityRef[] = [{ kind: "vertex", bodyId: "b", vertexId: 0 }, { kind: "vertex", bodyId: "b", vertexId: 1 }, { kind: "vertex", bodyId: "c", vertexId: 0 }, { kind: "edge", bodyId: "b", edgeId: 1 }];
    const c = countSelection(refs);
    expect(c.vertex).toBe(3);
    expect(c.edge).toBe(1);
    expect(c.total).toBe(4);
    expect(new Set(refs.map(refKey)).size).toBe(4);
    expect(refKey({ kind: "vertex", bodyId: "b", vertexId: 0 })).not.toBe(refKey({ kind: "edge", bodyId: "b", edgeId: 0 }));
    expect(refKey({ kind: "construction", stepId: "k1" })).toBe("construction:k1");
  });

  it("is a kind picking knows, before the lines and ahead of the construction planes", () => {
    expect(allPickKinds.indexOf("vertex")).toBeLessThan(allPickKinds.indexOf("sketch"));
    expect(allPickKinds.indexOf("vertex")).toBeLessThan(allPickKinds.indexOf("edge"));
    expect(allPickKinds.indexOf("construction")).toBeGreaterThan(allPickKinds.indexOf("face"));
  });
});

describe("the hits under the pointer (Alt + wheel)", () => {
  const entry = (ref: EntityRef, depth: number, distancePx: number, hidden = false): HitEntry => ({ ref, point: [0, 0, 0], depth, distancePx, hidden });

  it("lists the corner, then the edge, then the face when they lie at one place, whatever the order they came in", () => {
    const vertex: EntityRef = { kind: "vertex", bodyId: "b", vertexId: 2 };
    const edge: EntityRef = { kind: "edge", bodyId: "b", edgeId: 4 };
    const face: EntityRef = { kind: "face", bodyId: "b", faceId: 1 };
    const out = orderHits([entry(face, 100, 0), entry(edge, 100, 0), entry(vertex, 100, 6)], 0.2);
    expect(out.map((h) => h.ref.kind)).toEqual(["vertex", "edge", "face"]);
  });

  it("a hidden corner far behind stays behind: the order is the distance from the camera, and no transparency value takes part", () => {
    const near: EntityRef = { kind: "face", bodyId: "b", faceId: 1 };
    const farVertex: EntityRef = { kind: "vertex", bodyId: "b", vertexId: 7 };
    const out = orderHits([entry(farVertex, 160, 2, true), entry(near, 100, 0)], 0.2);
    expect(out.map((h) => h.ref.kind)).toEqual(["face", "vertex"]);
    expect(out[1]!.hidden).toBe(true);
  });
});

describe("construction geometry that the host registers", () => {
  const items: ConstructionPickable[] = [
    { type: "point", stepId: "p1", point: [10, 10, 10] },
    { type: "axis", stepId: "a1", from: [-50, 0, 30], to: [50, 0, 30] },
    { type: "plane", stepId: "pl1", frame: { origin: [0, 0, 0], xAxis: [1, 0, 0], yAxis: [0, 1, 0] }, halfWidth: 30, halfHeight: 20 },
  ];
  const ctx = (x: number, y: number, view: ViewState = home) => ({ view, lens, ray: screenRay(view, lens, x, y), x, y });

  it("a point is picked within the pixel distance and names its step", () => {
    const s = screenOf([10, 10, 10]);
    const hit = constructionCandidates(items, ctx(s.x + 4, s.y)).point!;
    expect(hit.ref).toEqual({ kind: "construction", stepId: "p1" });
    expect(hit.distancePx).toBeCloseTo(4, 6);
    expect(constructionCandidates(items, ctx(s.x + 40, s.y)).point).toBeNull();
  });

  it("an axis is picked along its length within its distance and names its step", () => {
    const s = screenOf([0, 0, 30]);
    const hit = constructionCandidates(items, ctx(s.x, s.y + 2)).axis!;
    expect(hit.ref).toEqual({ kind: "construction", stepId: "a1" });
    expect(constructionCandidates(items, ctx(s.x, s.y + CONSTRUCTION_AXIS_PICK_PX + 8)).axis).toBeNull();
    // Past the end of the piece it is not there any more.
    const past = screenOf([200, 0, 30]);
    expect(constructionCandidates(items, ctx(past.x, past.y)).axis).toBeNull();
  });

  it("a plane is picked inside its rectangle only", () => {
    const inside = screenOf([10, 5, 0]);
    expect(constructionCandidates(items, ctx(inside.x, inside.y)).plane?.ref).toEqual({ kind: "construction", stepId: "pl1" });
    const outside = screenOf([45, 5, 0]);
    expect(constructionCandidates(items, ctx(outside.x, outside.y)).plane).toBeNull();
    const aboveEdge = screenOf([10, 25, 0]);
    expect(constructionCandidates(items, ctx(aboveEdge.x, aboveEdge.y)).plane).toBeNull();
  });

  it("every hit under the pointer is listed for the hit stack: points and axes by pixel distance, planes by depth", () => {
    const two: ConstructionPickable[] = [
      { type: "plane", stepId: "far", frame: { origin: [0, 0, -10], xAxis: [1, 0, 0], yAxis: [0, 1, 0] }, halfWidth: 50, halfHeight: 50 },
      { type: "plane", stepId: "near", frame: { origin: [0, 0, 10], xAxis: [1, 0, 0], yAxis: [0, 1, 0] }, halfWidth: 50, halfHeight: 50 },
    ];
    const s = screenOf([0, 0, 0]);
    const hits = constructionHits(two, ctx(s.x, s.y));
    expect(hits.plane.map((h) => (h.ref as { stepId: string }).stepId)).toEqual(["near", "far"]);
    expect(hits.point).toEqual([]);
    expect(hits.axis).toEqual([]);
  });

  it("nothing registered gives nothing; a plane seen edge-on is not picked", () => {
    expect(constructionCandidates([], ctx(500, 300))).toEqual({ point: null, axis: null, plane: null, systemPlane: null });
    const edgeOn: ConstructionPickable[] = [{ type: "plane", stepId: "e", frame: { origin: [0, 0, 0], xAxis: [1, 0, 0], yAxis: [0, 0, 1] }, halfWidth: 30, halfHeight: 20 }];
    const side: ViewState = { target: [0, 0, 0], azimuth: Math.PI / 2, elevation: 0, distance: 200 };
    const s = worldToScreen(side, lens, [0, 0, 0])!;
    expect(constructionCandidates(edgeOn, ctx(s.x, s.y, side)).plane).toBeNull();
  });
});
