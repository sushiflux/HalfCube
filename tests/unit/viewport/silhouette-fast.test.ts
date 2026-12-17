// The silhouette candidates are found with hash tables of numbers since 2026-12-12 (they held up the window for 0.65 s on
// 500 000 triangles). This test keeps the earlier search with string keys as the reference and checks that the new one gives exactly the
// same candidates, in the same order, on bodies with seams, B-rep edges, holes, non-manifold edges and far from the origin.
import { describe, expect, it } from "vitest";
import { boundsOfPositions, boundsSize, length } from "../../../app/src/viewport/math.ts";
import { MAX_OUTLINED_MESH_TRIANGLES, silhouetteCandidates, type SilhouetteCandidates } from "../../../app/src/viewport/silhouette.ts";
import type { BodyData } from "../../../app/src/viewport/types.ts";
import { xyzLike } from "../../../app/src/viewport/render-origin.ts";
import { boxBody, cylinderBody, offsetBody, prismBody, torusBody, frameTriangles } from "../../../app/src/dev/viewport-sample.ts";

/** The search as it was before 2026-12-12 (silhouette.ts at commit 5fcd031), unchanged apart from the names. */
function referenceCandidates(body: Pick<BodyData, "positions" | "indices" | "faceIds" | "edges" | "mesh">): SilhouetteCandidates {
  const empty: SilhouetteCandidates = { positions: new Float32Array(0), normalsA: new Float32Array(0), normalsB: new Float32Array(0), heights: new Float32Array(0), radii: new Float32Array(0), reaches: new Float32Array(0), ends: new Uint32Array(0), vertexCount: 0, count: 0 };
  if (body.mesh === true && body.indices.length / 3 > MAX_OUTLINED_MESH_TRIANGLES) return empty;
  const { positions, indices, faceIds } = body;
  const triangles = indices.length / 3;
  const size = positions.length > 0 ? length(boundsSize(boundsOfPositions(positions))) : 0;
  const step = Math.max(size * 1e-7, 1e-9);
  const n = positions.length / 3;
  const byKey = new Map<string, number>();
  const keys: string[] = [];
  const ids = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(positions[i * 3]! / step)},${Math.round(positions[i * 3 + 1]! / step)},${Math.round(positions[i * 3 + 2]! / step)}`;
    let id = byKey.get(k);
    if (id === undefined) {
      id = keys.length;
      byKey.set(k, id);
      keys.push(k);
    }
    ids[i] = id;
  }
  const normals = new Float64Array(triangles * 3);
  const area2 = new Float64Array(triangles);
  const valid = new Uint8Array(triangles);
  for (let t = 0; t < triangles; t++) {
    const a = indices[t * 3]! * 3, b = indices[t * 3 + 1]! * 3, c = indices[t * 3 + 2]! * 3;
    const ux = positions[b]! - positions[a]!, uy = positions[b + 1]! - positions[a + 1]!, uz = positions[b + 2]! - positions[a + 2]!;
    const vx = positions[c]! - positions[a]!, vy = positions[c + 1]! - positions[a + 1]!, vz = positions[c + 2]! - positions[a + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-30) continue;
    area2[t] = l;
    normals[t * 3] = nx / l;
    normals[t * 3 + 1] = ny / l;
    normals[t * 3 + 2] = nz / l;
    valid[t] = 1;
  }
  const MANY = -1;
  const first = new Map<number, number>();
  const second = new Map<number, number>();
  const w = keys.length;
  for (let t = 0; t < triangles; t++) {
    if (!valid[t]) continue;
    for (let k = 0; k < 3; k++) {
      const wa = ids[indices[t * 3 + k]!]!, wb = ids[indices[t * 3 + ((k + 1) % 3)]!]!;
      if (wa === wb) continue;
      const key = wa < wb ? wa * w + wb : wb * w + wa;
      if (!first.has(key)) first.set(key, t * 3 + k);
      else second.set(key, second.has(key) ? MANY : t);
    }
  }
  let brep: { points: Set<string>; segments: Set<string> } | null = null;
  if (body.edges && body.edges.ids.length > 0) {
    const e = body.edges;
    const k = (i: number) => `${Math.round(e.positions[i * 3]! / step)},${Math.round(e.positions[i * 3 + 1]! / step)},${Math.round(e.positions[i * 3 + 2]! / step)}`;
    brep = { points: new Set(), segments: new Set() };
    for (let x = 0; x < e.ids.length; x++) {
      const from = e.offsets[x]!, to = e.offsets[x + 1]!;
      for (let v = from; v < to; v++) brep.points.add(k(v));
      for (let v = from; v + 1 < to; v++) {
        brep.segments.add(`${k(v)}|${k(v + 1)}`);
        brep.segments.add(`${k(v + 1)}|${k(v)}`);
      }
    }
  }
  const out: { a: number; b: number; ta: number; tb: number; wa: number; wb: number }[] = [];
  for (const [key, at] of first) {
    const tb = second.get(key);
    if (tb === undefined || tb === MANY) continue;
    const ta = Math.floor(at / 3), k = at % 3;
    if (faceIds[ta] !== faceIds[tb]) continue;
    const d = normals[ta * 3]! * normals[tb * 3]! + normals[ta * 3 + 1]! * normals[tb * 3 + 1]! + normals[ta * 3 + 2]! * normals[tb * 3 + 2]!;
    if (d >= 1 - 1e-9) continue;
    const va = indices[ta * 3 + k]!, vb = indices[ta * 3 + ((k + 1) % 3)]!;
    const wa = ids[va]!, wb = ids[vb]!;
    if (brep && brep.points.has(keys[wa]!) && brep.points.has(keys[wb]!) && brep.segments.has(`${keys[wa]}|${keys[wb]}`)) continue;
    out.push({ a: va, b: vb, ta, tb, wa, wb });
  }
  const count = out.length;
  const p = xyzLike(positions, count * 6), na = new Float32Array(count * 3), nb = new Float32Array(count * 3), ends = new Uint32Array(count * 2);
  const radii = new Float32Array(count), heights = new Float32Array(count);
  out.forEach((e, i) => {
    ends[i * 2] = e.wa;
    ends[i * 2 + 1] = e.wb;
    const edgeLength = Math.hypot(positions[e.b * 3]! - positions[e.a * 3]!, positions[e.b * 3 + 1]! - positions[e.a * 3 + 1]!, positions[e.b * 3 + 2]! - positions[e.a * 3 + 2]!);
    const dot = normals[e.ta * 3]! * normals[e.tb * 3]! + normals[e.ta * 3 + 1]! * normals[e.tb * 3 + 1]! + normals[e.ta * 3 + 2]! * normals[e.tb * 3 + 2]!;
    const height = (area2[e.ta]! + area2[e.tb]!) / 2 / Math.max(edgeLength, 1e-30);
    heights[i] = height;
    radii[i] = Math.min(1e6, height / Math.max(Math.acos(Math.max(-1, Math.min(1, dot))), 1e-6));
    for (let c = 0; c < 3; c++) {
      p[i * 6 + c] = positions[e.a * 3 + c]!;
      p[i * 6 + 3 + c] = positions[e.b * 3 + c]!;
      na[i * 3 + c] = normals[e.ta * 3 + c]!;
      nb[i * 3 + c] = normals[e.tb * 3 + c]!;
    }
  });
  // The reach came later (outline-ribbon.test.ts checks it); it is not part of this comparison.
  return { positions: p, normalsA: na, normalsB: nb, heights, radii, reaches: new Float32Array(count), ends, vertexCount: keys.length, count };
}

/** A torus whose vertices are moved a little at random (fixed seed): no two triangles coplanar, seams still welded. */
function bumpyTorus(seed: number): BodyData {
  const t = torusBody("bumpy", [3, -2, 1], 30, 9, 48, 24);
  let s = seed;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5) * 0.05;
  const positions = t.positions.slice();
  // Seam copies sit at the same place before the bump; bump by the place, so they stay together.
  const bumps = new Map<string, [number, number, number]>();
  for (let i = 0; i < positions.length; i += 3) {
    const key = `${positions[i]!.toFixed(4)},${positions[i + 1]!.toFixed(4)},${positions[i + 2]!.toFixed(4)}`;
    let b = bumps.get(key);
    if (!b) bumps.set(key, (b = [rnd(), rnd(), rnd()]));
    positions[i] = positions[i]! + b[0];
    positions[i + 1] = positions[i + 1]! + b[1];
    positions[i + 2] = positions[i + 2]! + b[2];
  }
  return { ...t, positions };
}

/** Two faces on a torus (half the triangles each) and a B-rep edge polyline along the boundary of one ring of the mesh. */
function torusWithFaces(): BodyData {
  const t = torusBody("faces", [0, 0, 0], 25, 8, 32, 16);
  const faceIds = Uint32Array.from(t.faceIds, (_, i) => (i < t.faceIds.length / 2 ? 0 : 1));
  const ringV = 17;
  const pts: number[] = [];
  for (let j = 0; j < ringV; j++) pts.push(t.positions[(5 * ringV + j) * 3]!, t.positions[(5 * ringV + j) * 3 + 1]!, t.positions[(5 * ringV + j) * 3 + 2]!);
  return { ...t, faceIds, edges: { positions: Float32Array.from(pts), offsets: Uint32Array.from([0, ringV]), ids: Uint32Array.from([7]) } };
}

/** Three triangles on one edge (non-manifold): the edge is no candidate. */
function fin(): BodyData {
  const positions = Float32Array.from([0, 0, 0, 10, 0, 0, 5, 8, 0, 5, -8, 1, 5, 0, 9]);
  const indices = Uint32Array.from([0, 1, 2, 1, 0, 3, 0, 1, 4]);
  return { id: "fin", positions, normals: new Float32Array(positions.length), indices, faceIds: new Uint32Array(3) };
}

/** Everything the search returns, as plain arrays (compared exactly). */
function plain(c: SilhouetteCandidates) {
  return {
    count: c.count,
    vertexCount: c.vertexCount,
    ends: Array.from(c.ends),
    positions: Array.from(c.positions),
    normalsA: Array.from(c.normalsA),
    normalsB: Array.from(c.normalsB),
    heights: Array.from(c.heights),
    radii: Array.from(c.radii),
  };
}

describe("silhouette candidates with number hash tables", () => {
  const plane = { origin: [0, 0, 0] as const, xAxis: [1, 0, 0] as const, yAxis: [0, 1, 0] as const };
  const bodies: [string, BodyData][] = [
    ["box (B-rep edges only)", boxBody("box", [-4, -3, 0], [4, 3, 2])],
    ["cylinder (seam, B-rep circles)", cylinderBody("cyl", [7, -1], 5, 0, 12, 48)],
    ["torus (every edge a candidate)", torusBody("torus", [0, 0, 5], 20, 6, 40, 20)],
    ["bumpy torus", bumpyTorus(7)],
    ["torus with two faces and a B-rep edge", torusWithFaces()],
    ["prism with a hole", prismBody("prism", plane, frameTriangles(0, 0, 30, 20, 4), 0, 6)],
    ["non-manifold fin", fin()],
    ["cylinder 5 000 000 mm out", offsetBody(cylinderBody("far", [0, 0], 3, 0, 4, 32), [5_000_000, -2_000_000, 1_000_000])],
    ["torus 500 000 mm out", offsetBody(torusBody("far-torus", [0, 0, 0], 12, 4, 24, 12), [500_000, 0, -500_000])],
  ];
  for (const [name, body] of bodies) {
    it(`finds exactly the candidates of the earlier search, in the same order: ${name}`, () => {
      const found = silhouetteCandidates(body), reference = referenceCandidates(body);
      // Where the surface is hollow across an edge the search reports no height and no radius since 2026-12-15 (outline-ribbon.test.ts checks where).
      for (let i = 0; i < found.count; i++) if (found.heights[i] === 0 && found.radii[i] === 0) reference.heights[i] = reference.radii[i] = 0;
      expect(plain(found)).toEqual(plain(reference));
    });
  }

  it("an imported mesh over the limit still has none", () => {
    const big = { ...torusBody("mesh", [0, 0, 0], 20, 5, 250, 125), mesh: true as const };
    expect(big.indices.length / 3).toBeGreaterThan(MAX_OUTLINED_MESH_TRIANGLES);
    expect(silhouetteCandidates(big).count).toBe(0);
  });
});
