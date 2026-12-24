// The view of a placed part (viewport/placed-frame.ts): what looks at it goes into the coordinates of the part and what is found there comes back. The measure is
// the part whose points were moved themselves, also far from the origin.
import { describe, expect, it } from "vitest";
import type { Placement } from "../../../app/src/assembly/placement.ts";
import { cameraBasis } from "../../../app/src/viewport/camera.ts";
import { boundsOfPositions, dot, sub, type Vec3 } from "../../../app/src/viewport/math.ts";
import { basisIn, boundsOut, directionIn, directionOut, planeIn, pointIn, pointOut, rayIn, samePlace, tightBoundsOut, viewerIn, type At } from "../../../app/src/viewport/placed-frame.ts";
import { quatAxisAngle } from "../../../app/src/viewport/rotation.ts";

const TURN = quatAxisAngle([0.3, -0.5, 0.8], 1.1);
const PLACES: [string, Placement][] = [
  ["turned", { move: [12, -7, 30], turn: TURN }],
  ["moved only", { move: [12, -7, 30], turn: [0, 0, 0, 1] }],
  ["far from the origin", { move: [4_000_000, -9_000_000, 1_000_000], turn: TURN }],
];
const POINTS: Vec3[] = [[1, 2, 3], [-40, 0.5, 7], [0, 0, 0]];
/** How far two points are apart in the worst of the three numbers. */
const off = (a: Vec3, b: Vec3): number => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));

describe.each(PLACES)("a placed part, %s", (_name, at) => {
  it("points and directions go in and come back", () => {
    for (const p of POINTS) {
      expect(off(pointIn(at, pointOut(at, p)), p)).toBeLessThan(1e-8);
      expect(off(directionIn(at, directionOut(at, p)), p)).toBeLessThan(1e-10);
    }
  });

  it("depth, sideways and upward distances are the same on both sides", () => {
    const b = cameraBasis({ target: [at.move[0] + 3, at.move[1], at.move[2]], azimuth: 0.7, elevation: 0.4, distance: 250, roll: 0.2 });
    const own = basisIn(at, b);
    for (const p of POINTS) {
      const world = sub(pointOut(at, p), b.eye), inside = sub(p, own.eye);
      for (const axis of ["right", "up", "forward"] as const) expect(dot(inside, own[axis])).toBeCloseTo(dot(world, b[axis]), 7);
    }
  });

  it("a ray and a plane keep their distances to every point", () => {
    const ray = rayIn(at, { origin: pointOut(at, [5, 5, 50]), dir: directionOut(at, [0, 0, -1]) });
    expect(off(ray.origin, [5, 5, 50])).toBeLessThan(1e-8);
    expect(off(ray.dir, [0, 0, -1])).toBeLessThan(1e-10);
    const plane = planeIn(at, { point: pointOut(at, [0, 0, 4]), normal: directionOut(at, [0, 1, 0]) });
    expect(off(plane.point, [0, 0, 4])).toBeLessThan(1e-8);
    expect(off(plane.normal, [0, 1, 0])).toBeLessThan(1e-10);
    const seen = viewerIn(at, { kind: "perspective", eye: pointOut(at, [9, 8, 7]) });
    expect(off(seen.kind === "perspective" ? seen.eye : [0, 0, 0], [9, 8, 7])).toBeLessThan(1e-8);
  });

  it("the tight box is the box of the moved points, the quick one holds it", () => {
    const positions = Float32Array.from({ length: 300 }, (_, i) => Math.sin(i * 12.9898) * 20);
    const own = boundsOfPositions(positions);
    const moved = new Float64Array(positions.length);
    for (let i = 0; i < positions.length; i += 3) moved.set(pointOut(at, [positions[i]!, positions[i + 1]!, positions[i + 2]!]), i);
    const exact = boundsOfPositions(moved);
    const tight = tightBoundsOut(at, positions, own), quick = boundsOut(at, own);
    expect(off(tight.min, exact.min)).toBeLessThan(1e-7);
    expect(off(tight.max, exact.max)).toBeLessThan(1e-7);
    for (let k = 0; k < 3; k++) {
      expect(quick.min[k]).toBeLessThanOrEqual(exact.min[k]! + 1e-8);
      expect(quick.max[k]).toBeGreaterThanOrEqual(exact.max[k]! - 1e-8);
    }
  });
});

describe("nothing placed", () => {
  it("gives back the very same objects", () => {
    const at: At = null;
    const p: Vec3 = [1, 2, 3], ray = { origin: p, dir: p }, plane = { point: p, normal: p }, b = cameraBasis({ target: p, azimuth: 0, elevation: 0, distance: 1 });
    const viewer = { kind: "orthographic" as const, forward: p };
    expect([pointIn(at, p), pointOut(at, p), rayIn(at, ray), planeIn(at, plane), basisIn(at, b)]).toEqual([p, p, ray, plane, b]);
    expect(rayIn(at, ray)).toBe(ray);
    expect(basisIn(at, b)).toBe(b);
    expect(viewerIn(at, viewer)).toBe(viewer);
  });

  it("places are compared number by number", () => {
    const a: Placement = { move: [1, 2, 3], turn: [0, 0, 0, 1] };
    expect(samePlace(a, { move: [1, 2, 3], turn: [0, 0, 0, 1] })).toBe(true);
    expect(samePlace(a, { move: [1, 2, 4], turn: [0, 0, 0, 1] })).toBe(false);
    expect(samePlace(a, null)).toBe(false);
    expect(samePlace(null, null)).toBe(true);
  });
});
