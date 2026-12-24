// What is picked on a placed part must be what would be picked on the same part with every point moved by the processor (bakedBody): the same faces, edges and
// corners at the same places, for parts that are turned, far from the origin, cut by a section or several in a frame, and in whatever order they are.
import { describe, expect, it } from "vitest";
import type { Placement } from "../../../app/src/assembly/placement.ts";
import { boxBody, cylinderBody } from "../../../app/src/dev/viewport-sample.ts";
import { cameraBasis, DEFAULT_FOV_Y, screenRay, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import { bodyEdgeSegments, buildFaceIndex } from "../../../app/src/viewport/geometry.ts";
import { boundsOfPositions, distance, type Vec3 } from "../../../app/src/viewport/math.ts";
import { nearestPoint, nearestSegment, rayMesh } from "../../../app/src/viewport/picking.ts";
import { bakedBody } from "../../../app/src/viewport/placed-content.ts";
import { basisIn, outlineOut, planeIn, pointOut, rayIn, tightBoundsOut } from "../../../app/src/viewport/placed-frame.ts";
import { rectRegion } from "../../../app/src/viewport/region-select.ts";
import { selectInScene, type SceneBody } from "../../../app/src/viewport/region-targets.ts";
import { quatAxisAngle } from "../../../app/src/viewport/rotation.ts";
import { cutBody, outlineOf, outlineSegments, planeAxes } from "../../../app/src/viewport/section-clip.ts";
import type { SelectFilter } from "../../../app/src/viewport/select-model.ts";
import { refKey, type BodyData } from "../../../app/src/viewport/types.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 900, height: 700 };
const TURN = quatAxisAngle([0.4, 0.2, -0.9], 2.3);
const PLACES: [string, Placement][] = [
  ["turned near the origin", { move: [14, -30, 8], turn: TURN }],
  ["400 m from the origin", { move: [400_000, -250_000, 90_000], turn: TURN }],
];
/** The part with its edge ends as corners. */
const withCorners = (b: BodyData): BodyData => ({ ...b, vertices: b.edges!.positions });
const PARTS: [string, BodyData][] = [
  ["box", withCorners(boxBody("b1", [-20, -15, -10], [20, 15, 10]))],
  ["cylinder", withCorners(cylinderBody("b1", [0, 0], 18, -10, 20))],
];
const cases = PLACES.flatMap(([where, at]) => PARTS.flatMap(([what, body]) => (["perspective", "orthographic"] as const).map((projection) => [`${what}, ${where}, ${projection}`, body, at, projection] as const)));
// Far out, the moved points are only as exact as their stored digits: the placed mesh is the better one there.
const tolerance = (at: Placement): number => Math.max(1e-4, Math.max(...at.move.map(Math.abs)) * 2 ** -23);

describe.each(cases)("%s", (_name, body, at, projection) => {
  const view: ViewState = { target: at.move, azimuth: 0.5, elevation: 0.35, distance: 160, projection };
  const baked = bakedBody({ ...body, at });
  const basis = cameraBasis(view), inside = basisIn(at, basis);
  const grid = Array.from({ length: 19 * 15 }, (_, i): [number, number] => [40 + (i % 19) * 46, 30 + Math.floor(i / 19) * 45]);

  it("a ray meets the same face at the same point", () => {
    const rays = grid.map(([x, y]) => screenRay(view, lens, x, y, basis));
    const expected = rays.map((ray) => rayMesh(ray, baked.positions, baked.indices)), found = rays.map((ray) => rayMesh(rayIn(at, ray), body.positions, body.indices));
    const face = (b: BodyData, hit: (typeof found)[number]) => hit && b.faceIds[hit.triangle];
    expect(found.map((h) => face(body, h))).toEqual(expected.map((h) => face(baked, h)));
    expect(found.filter((h) => h !== null).length).toBeGreaterThan(20);
    expect(Math.max(...found.map((h, i) => Math.abs((h?.t ?? 0) - (expected[i]?.t ?? 0))))).toBeLessThan(tolerance(at) * 20);
    expect(Math.max(...rays.map((ray) => distance(pointOut(at, rayIn(at, ray).origin), ray.origin)))).toBeLessThan(1e-6);
  });

  it("the nearest edge and the nearest corner are the same", () => {
    const own = bodyEdgeSegments(body.edges!), moved = bodyEdgeSegments(baked.edges!);
    const a = grid.map(([x, y]) => nearestSegment(view, lens, own, x, y, 14, inside)), b = grid.map(([x, y]) => nearestSegment(view, lens, moved, x, y, 14, basis));
    expect(a.map((h) => h === null)).toEqual(b.map((h) => h === null));
    expect(a.filter((h) => h !== null).length).toBeGreaterThan(10);
    expect(Math.max(...a.map((h, i) => Math.abs((h?.distancePx ?? 0) - (b[i]?.distancePx ?? 0))))).toBeLessThan(0.05);
    expect(Math.max(...a.map((h, i) => Math.abs((h?.depth ?? 0) - (b[i]?.depth ?? 0))))).toBeLessThan(0.5);
    const p = grid.map(([x, y]) => nearestPoint(view, lens, body.vertices!, x, y, 30, inside)), q = grid.map(([x, y]) => nearestPoint(view, lens, baked.vertices!, x, y, 30, basis));
    expect(p.filter((h) => h !== null).length).toBeGreaterThan(3);
    expect(p.map((h) => h === null)).toEqual(q.map((h) => h === null));
    expect(Math.max(...p.map((h, i) => Math.abs((h?.distancePx ?? 0) - (q[i]?.distancePx ?? 0))))).toBeLessThan(0.05);
  });

  it("a section cuts it in the same outline and leaves the same triangles", () => {
    const plane = { point: pointOut(at, [2, 1, 1]), normal: [0.36, 0.48, 0.8] as Vec3 };
    const there = planeIn(at, plane);
    const axes = planeAxes(plane.normal);
    const own = outlineOf(body, boundsOfPositions(body.positions), there, true, { u: planeIn(at, { point: plane.point, normal: axes.u }).normal, v: planeIn(at, { point: plane.point, normal: axes.v }).normal })!;
    const moved = outlineOf(baked, boundsOfPositions(baked.positions), plane, true)!;
    const ends = (o: typeof own) => boundsOfPositions(outlineSegments(o).positions);
    const a = ends(outlineOut(at, own)), b = ends(moved);
    expect(distance(a.min, b.min)).toBeLessThan(tolerance(at) * 4);
    expect(distance(a.max, b.max)).toBeLessThan(tolerance(at) * 4);
    const left = cutBody(body, boundsOfPositions(body.positions), there, own), right = cutBody(baked, boundsOfPositions(baked.positions), plane, moved);
    expect(new Set(left.faceIds)).toEqual(new Set(right.faceIds));
    const la = tightBoundsOut(at, left.positions, boundsOfPositions(left.positions)), ra = boundsOfPositions(right.positions);
    expect(distance(la.min, ra.min)).toBeLessThan(tolerance(at) * 4);
    expect(distance(la.max, ra.max)).toBeLessThan(tolerance(at) * 4);
  });
});

describe("a frame over placed parts", () => {
  const part = boxBody("b1", [-8, -6, -5], [8, 6, 5]);
  const places: Placement[] = [0, 1, 2, 3, 4].map((i) => ({ move: [i * 22 - 44, (i % 2) * 30, i * 4], turn: quatAxisAngle([i + 1, 2, -i], i * 0.7) }));
  const view: ViewState = { target: [0, 10, 5], azimuth: 0.6, elevation: 0.5, distance: 260 };
  const sceneBody = (data: BodyData, id: string, at?: Placement): SceneBody => ({
    id: id,
    component: null,
    positions: data.positions,
    indices: data.indices,
    faces: buildFaceIndex(data.faceIds),
    edges: bodyEdgeSegments(data.edges!),
    ...(at ? { at } : {}),
  });
  const placed = places.map((at, i) => sceneBody(part, `b1@i${i}`, at));
  const moved = places.map((at, i) => sceneBody(bakedBody({ ...part, at }), `b1@i${i}`));
  const frames = [[[100, 80], [520, 600]], [[520, 600], [100, 80]], [[300, 200], [700, 500]], [[700, 500], [300, 200]]] as const;
  const taken = (bodies: SceneBody[], k: number, filter: SelectFilter): string[] =>
    selectInScene({ view, lens, bodies, sketches: [], linesSeeThrough: false }, { region: rectRegion(frames[k]![0], frames[k]![1])!, filter, through: k % 3 === 0 }).map((r) => refKey(r));

  it("takes the same bodies, faces and edges, whatever their order", () => {
    let most = 0;
    for (let k = 0; k < frames.length; k++) {
      for (const only of ["body", "face", "edge"] as const) {
        const filter = { component: false, body: false, face: false, edge: false, vertex: false, sketch: false, [only]: true } as SelectFilter;
        const a = taken(placed, k, filter).sort();
        expect(a).toEqual(taken(moved, k, filter).sort());
        expect(a).toEqual(taken([...placed].reverse(), k, filter).sort());
        most = Math.max(most, a.length);
      }
    }
    expect(most).toBeGreaterThan(3);
  });
});
