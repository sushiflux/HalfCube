// What a ray meets of a body under a section (viewport/pick-solid.ts): the shown part of the ray, the closed cut, the open cut one looks through, the whole mesh
// with its own triangle numbers, and the same answers as from a body that is really cut at the plane, with the tree of a large mesh and without.
import { describe, expect, it } from "vitest";
import type { Ray } from "../../../app/src/viewport/camera.ts";
import { boundsOfPositions, dot, normalize, sub, type Vec3 } from "../../../app/src/viewport/math.ts";
import { buildMeshTree } from "../../../app/src/viewport/mesh-tree.ts";
import { allHits, nearestHit, shownRange, type SolidTarget } from "../../../app/src/viewport/pick-solid.ts";
import { rayMesh } from "../../../app/src/viewport/picking.ts";
import { CAP_FACE, cutBody, outlineOf, type CutPlane } from "../../../app/src/viewport/section-clip.ts";
import { boxTriangles } from "../model/mesh-fixture.ts";

const positions = Float32Array.from(boxTriangles(10, 20, 30).flat(2));
const indices = Uint32Array.from({ length: positions.length / 3 }, (_, i) => i);
const mesh = { positions, indices, faceIds: Uint32Array.from({ length: indices.length / 3 }, (_, t) => Math.floor(t / 2)) };
const bounds = boundsOfPositions(positions);
const middle: Vec3 = [0, 1, 2].map((k) => (bounds.min[k]! + bounds.max[k]!) / 2) as unknown as Vec3;
const tree = (() => {
  const steps = buildMeshTree(positions, indices);
  for (;;) {
    const s = steps.next();
    if (s.done) return s.value;
  }
})();
const target = (plane: CutPlane | null, closed = true, withTree = false): SolidTarget => ({ mesh, bounds, tree: withTree ? tree : null, cut: plane && { plane, outline: closed ? outlineOf(mesh, bounds, plane, true) : null } });
const half: CutPlane = { point: middle, normal: [0, 0, 1] };
const down: Ray = { origin: [middle[0] + 1, middle[1] + 3, bounds.max[2] + 50], dir: [0, 0, -1] };
const up: Ray = { origin: [middle[0] + 1, middle[1] + 3, bounds.min[2] - 50], dir: [0, 0, 1] };

describe("the part of a ray that a section shows", () => {
  it("begins at the plane, ends at it, is the whole ray or nothing", () => {
    const from: Vec3 = [0, 0, 10], plane: CutPlane = { point: [0, 0, 4], normal: [0, 0, 1] };
    expect(shownRange({ origin: from, dir: [0, 0, -1] }, plane, 0)).toEqual({ from: 6, to: Infinity });
    expect(shownRange({ origin: [0, 0, 0], dir: [0, 0, 1] }, plane, 0)).toEqual({ from: 0, to: 4 });
    expect(shownRange({ origin: [0, 0, 0], dir: [0, 0, -1] }, plane, 0)).toEqual({ from: 0, to: Infinity });
    expect(shownRange({ origin: from, dir: [0, 0, 1] }, plane, 0)).toBeNull();
    expect(shownRange({ origin: from, dir: [1, 0, 0] }, plane, 0)).toBeNull();
    expect(shownRange({ origin: [0, 0, 0], dir: [1, 0, 0] }, plane, 0)).toMatchObject({ to: Infinity });
  });
});

describe("the nearest surface of a body", () => {
  it("is the cover of a whole body and the closed cut of one under a section", () => {
    expect(nearestHit(down, target(null))!.t).toBeCloseTo(50, 5);
    const cut = nearestHit(down, target(half))!;
    expect(cut).toMatchObject({ triangle: -1, faceId: CAP_FACE });
    expect(cut.t).toBeCloseTo(50 + (bounds.max[2] - bounds.min[2]) / 2, 5);
  });

  it("is the floor behind the open cut, with the number its triangle has in the whole mesh", () => {
    const hit = nearestHit(down, target(half, false))!;
    expect(hit.t).toBeCloseTo(50 + bounds.max[2] - bounds.min[2], 5);
    const corners = [0, 1, 2].map((c) => positions[indices[hit.triangle * 3 + c]! * 3 + 2]);
    expect(corners).toEqual([bounds.min[2], bounds.min[2], bounds.min[2]]);
    expect(hit.faceId).toBe(mesh.faceIds[hit.triangle]);
  });

  it("is none on the hidden side, beside the body and on a body that is hidden whole", () => {
    const side: Ray = { origin: [bounds.max[0] + 10, middle[1], bounds.max[2] - 1], dir: [-1, 0, 0] };
    expect(nearestHit(side, target(null))).not.toBeNull();
    expect(nearestHit(side, target(half))).toBeNull();
    expect(nearestHit({ origin: [bounds.max[0] + 50, 0, 100], dir: [0, 0, -1] }, target(half))).toBeNull();
    const gone: CutPlane = { point: [0, 0, bounds.min[2] - 1], normal: [0, 0, 1] };
    expect(nearestHit(down, target(gone))).toBeNull();
    expect(allHits(down, target(gone))).toEqual([]);
  });

  it("is what a body that is really cut at the plane gives, for planes and rays from everywhere, with the tree too", () => {
    let seed = 5, caps = 0, faces = 0;
    const part = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
    for (let n = 0; n < 12; n++) {
      const plane: CutPlane = { point: [middle[0] + part() * 3, middle[1] + part() * 5, middle[2] + part() * 8], normal: normalize([part(), part(), part()]) };
      for (const closed of [true, false]) {
        const cut = cutBody(mesh, bounds, plane, closed ? outlineOf(mesh, bounds, plane, true) : null);
        for (let i = 0; i < 60; i++) {
          const origin: Vec3 = [middle[0] + part() * 90, middle[1] + part() * 90, middle[2] + part() * 90];
          const dir = normalize(sub([middle[0] + part() * 5, middle[1] + part() * 10, middle[2] + part() * 15], origin));
          const ray: Ray = { origin, dir };
          const expected = rayMesh(ray, cut.positions, cut.indices);
          const hit = nearestHit(ray, target(plane, closed));
          expect(nearestHit(ray, target(plane, closed, true))).toEqual(hit);
          // Right at the border of the cut the two round differently.
          const at = hit && Math.abs(dot(sub([0, 1, 2].map((k) => origin[k]! + dir[k]! * hit.t) as unknown as Vec3, plane.point), plane.normal));
          if (hit && hit.faceId !== CAP_FACE && at! < 1e-3) continue;
          expect(hit === null).toBe(expected === null);
          if (!hit || !expected) continue;
          expect(hit.t).toBeCloseTo(expected.t, 3);
          expect(hit.faceId).toBe(cut.faceIds[expected.triangle]);
          if (hit.faceId === CAP_FACE) caps++;
          else faces++;
        }
      }
    }
    expect(caps).toBeGreaterThan(100);
    expect(faces).toBeGreaterThan(300);
  });
});

describe("every surface of a body along a ray", () => {
  it("names the closed cut in its place: after the floor seen from below, before it seen from above", () => {
    expect(allHits(down, target(half)).map((h) => h.faceId === CAP_FACE)).toEqual([true, false]);
    expect(allHits(up, target(half)).map((h) => h.faceId === CAP_FACE)).toEqual([false, true]);
    expect(allHits(up, target(half, false))).toHaveLength(1);
    expect(allHits(up, target(null))).toHaveLength(2);
    expect(allHits(up, target(half, true, true))).toEqual(allHits(up, target(half)));
  });
});
