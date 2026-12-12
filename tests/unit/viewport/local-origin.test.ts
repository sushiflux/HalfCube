// Roadmap 1.4: meshes come as float32 relative to a float64 origin per body (localOriginFreeMm). The app turns them back into model
// coordinates (64-bit far from the origin, the float32 buffer itself near it), and everything derived keeps that precision:
// picking, silhouette candidates, edge segments and the rebased GPU buffers.
import { describe, expect, it } from "vitest";
import { LOCAL_ORIGIN_FREE_MM, type BodyResult } from "../../../app/src/engine/generated/protocol.ts";
import { meshView } from "../../../app/src/model/payload.ts";
import { rayMesh } from "../../../app/src/viewport/picking.ts";
import { FLOAT32_EXACT_MM, float32Step, rebase, withOrigin, xyzFor, xyzFrom, xyzLike } from "../../../app/src/viewport/render-origin.ts";
import { silhouetteCandidates } from "../../../app/src/viewport/silhouette.ts";
import { buildSegments } from "../../../app/src/viewport/geometry.ts";
import { cylinderBody, offsetBody } from "../../../app/src/dev/viewport-sample.ts";

/** Points of a body in model coordinates (mm) that float32 cannot hold that far out: 1/1000 mm steps around `far`. */
const exact = (far: number): number[] => [far + 0.001, -far + 12.345, 7.006, far - 19.999, -far - 0.002, 0.125, far, -far, 30.5];

/** What the engine sends for these points: a whole-mm origin near their middle and float32 values relative to it. */
function sent(points: readonly number[], origin: { x: number; y: number; z: number }): Float32Array {
  const o = [origin.x, origin.y, origin.z];
  return Float32Array.from(points, (v, i) => v - o[i % 3]!);
}

describe("model coordinates from a local float32 buffer and its origin", () => {
  it("the engine and the app use the same distance within which float32 model coordinates are exact enough", () => {
    expect(FLOAT32_EXACT_MM).toBe(LOCAL_ORIGIN_FREE_MM);
    // At that distance float32 still steps below 0.5 um.
    expect(float32Step(FLOAT32_EXACT_MM - 1) / 2).toBeLessThan(0.0005);
  });

  it("a zero origin keeps the float32 buffer itself (no copy for the usual model near the origin)", () => {
    const local = new Float32Array([1, 2, 3, -4.5, 5, 6]);
    expect(withOrigin(local, { x: 0, y: 0, z: 0 })).toBe(local);
  });

  for (const far of [500_000, 5_000_000]) {
    it(`a body ${far} mm out comes back to 1e-6 mm in 64 bits; float32 model coordinates there could not`, () => {
      const points = exact(far);
      const origin = { x: far, y: -far, z: 15 };
      const world = withOrigin(sent(points, origin), origin);
      expect(world).toBeInstanceOf(Float64Array);
      let worst = 0, naive = 0;
      for (let i = 0; i < points.length; i++) {
        worst = Math.max(worst, Math.abs(world[i]! - points[i]!));
        naive = Math.max(naive, Math.abs(Math.fround(points[i]!) - points[i]!));
      }
      expect(worst).toBeLessThan(1e-6);
      expect(naive).toBeGreaterThan(1e-3);
    });
  }

  it("new buffers keep the kind that the coordinates need", () => {
    expect(xyzFor(6, 100)).toBeInstanceOf(Float32Array);
    expect(xyzFor(6, FLOAT32_EXACT_MM)).toBeInstanceOf(Float32Array);
    expect(xyzFor(6, FLOAT32_EXACT_MM + 1)).toBeInstanceOf(Float64Array);
    expect(xyzLike(new Float64Array(3), 9)).toBeInstanceOf(Float64Array);
    expect(xyzLike(new Float32Array(3), 9)).toBeInstanceOf(Float32Array);
    expect(xyzLike([1, 2, 3], 9)).toBeInstanceOf(Float32Array);
    const far = xyzFrom([500_000.001, 0, 0]);
    expect(far).toBeInstanceOf(Float64Array);
    expect(far[0]).toBe(500_000.001);
    expect(xyzFrom([1.5, -2, 3])).toBeInstanceOf(Float32Array);
  });
});

describe("the body mesh of an answer", () => {
  /** A one-triangle body with an edge of two points; positions and edge points share the origin. */
  function body(points: readonly number[], origin: { x: number; y: number; z: number }): { b: BodyResult; payload: ArrayBuffer } {
    const pos = sent(points, origin);
    const edge = sent(points.slice(0, 6), origin);
    const payload = new ArrayBuffer(36 + 36 + 12 + 4 + 24);
    new Float32Array(payload, 0, 9).set(pos);
    new Float32Array(payload, 36, 9).set([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    new Uint32Array(payload, 72, 3).set([0, 1, 2]);
    new Uint32Array(payload, 84, 1).set([0]);
    new Float32Array(payload, 88, 6).set(edge);
    const b = {
      bodyId: "far", featureId: "f1", meshKey: "k", preview: false, volume: 0, area: 1,
      bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }, faces: [], edges: [],
      mesh: {
        vertexCount: 3, triangleCount: 1, edgePointCount: 2, origin,
        positions: { offset: 0, byteLength: 36 }, normals: { offset: 36, byteLength: 36 }, indices: { offset: 72, byteLength: 12 },
        triangleFace: { offset: 84, byteLength: 4 }, edgePoints: { offset: 88, byteLength: 24 },
      },
    } as BodyResult;
    return { b, payload };
  }

  it("near the origin positions and edge points are views on the payload", () => {
    const { b, payload } = body([0, 0, 0, 10, 0, 0, 0, 10, 0], { x: 0, y: 0, z: 0 });
    const m = meshView(b, payload);
    expect(m.positions).toBeInstanceOf(Float32Array);
    expect(m.positions.buffer).toBe(payload);
    expect(m.edgePoints.buffer).toBe(payload);
  });

  it("far out positions and edge points are exact model coordinates, both with the one origin of the body", () => {
    const points = exact(5_000_000);
    const { b, payload } = body(points, { x: 5_000_000, y: -5_000_000, z: 15 });
    const m = meshView(b, payload);
    expect(m.positions).toBeInstanceOf(Float64Array);
    expect(m.edgePoints).toBeInstanceOf(Float64Array);
    for (let i = 0; i < 9; i++) expect(Math.abs(m.positions[i]! - points[i]!)).toBeLessThan(1e-6);
    for (let i = 0; i < 6; i++) expect(Math.abs(m.edgePoints[i]! - points[i]!)).toBeLessThan(1e-6);
    // The normals stay float32 views (directions do not need an origin).
    expect(m.normals.buffer).toBe(payload);
  });
});

describe("what is derived from a far body stays exact", () => {
  const far = [5_000_000, -2_000_000, 1_000_000] as const;
  const near = cylinderBody("c", [0, 0], 3, 0, 4, 32);
  const moved = offsetBody(near, [...far]);

  it("picking a far triangle hits the point a 64-bit ray gives, to 1e-6 mm", () => {
    const x = 5_000_000.0004, y = -2_000_000.0007;
    const tri = new Float64Array([x - 1, y - 1, 10.0001, x + 1, y - 1, 10.0001, x, y + 1, 10.0001]);
    const hit = rayMesh({ origin: [x, y, 50], dir: [0, 0, -1] }, tri, new Uint32Array([0, 1, 2]));
    expect(hit).not.toBeNull();
    expect(Math.abs(50 - hit!.t - 10.0001)).toBeLessThan(1e-6);
    // With float32 model coordinates the plane alone would already be off by the float32 step there.
    expect(Math.fround(x) - x).not.toBe(0);
  });

  it("silhouette candidates of the far body are those of the body near the origin, moved, in 64 bits", () => {
    const a = silhouetteCandidates(near), b = silhouetteCandidates(moved);
    expect(b.positions).toBeInstanceOf(Float64Array);
    expect(b.count).toBe(a.count);
    let worst = 0;
    for (let i = 0; i < a.positions.length; i++) worst = Math.max(worst, Math.abs(b.positions[i]! - far[i % 3]! - a.positions[i]!));
    expect(worst).toBeLessThan(1e-6);
  });

  it("edge segments far out are float64, near the origin float32", () => {
    const farLine = buildSegments([{ owner: 1, points: [[500_000.001, 0, 0], [500_010.002, 0, 0]] }]);
    expect(farLine.positions).toBeInstanceOf(Float64Array);
    expect(farLine.positions[3]).toBe(500_010.002);
    expect(buildSegments([{ owner: 1, points: [[0, 0, 0], [10, 0, 0]] }]).positions).toBeInstanceOf(Float32Array);
  });

  it("the GPU buffer of a far body is rebased to an anchor near it and keeps 1e-5 mm", () => {
    const r = rebase(moved.positions);
    let worst = 0;
    for (let i = 0; i < moved.positions.length; i++) worst = Math.max(worst, Math.abs(r.positions[i]! + r.anchor[i % 3]! - moved.positions[i]!));
    expect(r.positions).toBeInstanceOf(Float32Array);
    expect(worst).toBeLessThan(1e-5);
  });
});
