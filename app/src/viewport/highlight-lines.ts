// The lines a hovered or selected face is outlined with: the edges of its triangles that belong to one triangle only. The engine meshes every
// face on its own (no corner is shared between two faces), so the outline of a face is exactly the set of edges that have a triangle on one side
// only. A seam (the cut line of a cylinder, where the mesh has two corners at one place) lies between two triangles of the same face and is no
// outline, which is why corners at the same place count as one corner. Pure functions, tested in Node.

import { xyzLike, type XyzArray } from "./render-origin.ts";

/** Corners closer than this (mm) are one corner (the two sides of a seam). */
const WELD_MM = 1e-4;

/** Most triangles of one face an outline is worked out for: a face of a huge mesh body keeps the tint alone. */
export const MAX_OUTLINE_TRIANGLES = 200_000;

/**
 * The outline of some triangles as line segments, x0 y0 z0 x1 y1 z1 each, in the coordinates of `positions`. `triangles` are triangle numbers (as
 * the view's face index lists them). Empty for no triangle, for more than MAX_OUTLINE_TRIANGLES, and for a closed surface without an edge.
 */
export function triangleOutline(positions: ArrayLike<number>, indices: ArrayLike<number>, triangles: ArrayLike<number>): XyzArray {
  if (triangles.length === 0 || triangles.length > MAX_OUTLINE_TRIANGLES) return new Float32Array(0);
  const weld = new Map<string, number>();
  const canonical = new Map<number, number>();
  const corner = (vertex: number): number => {
    let id = canonical.get(vertex);
    if (id !== undefined) return id;
    const key = [0, 1, 2].map((k) => Math.round(positions[vertex * 3 + k]! / WELD_MM)).join(",");
    id = weld.get(key);
    if (id === undefined) {
      id = weld.size;
      weld.set(key, id);
    }
    canonical.set(vertex, id);
    return id;
  };
  // An edge by its two welded corners, smaller first; the count of the triangles on it and the corners it was first met with.
  const edges = new Map<number, { count: number; a: number; b: number }>();
  const stride = triangles.length * 3 + 1;
  for (let i = 0; i < triangles.length; i++) {
    const t = triangles[i]!;
    const v = [indices[t * 3]!, indices[t * 3 + 1]!, indices[t * 3 + 2]!];
    for (let e = 0; e < 3; e++) {
      const a = v[e]!;
      const b = v[(e + 1) % 3]!;
      const ca = corner(a);
      const cb = corner(b);
      if (ca === cb) continue;
      const key = Math.min(ca, cb) * stride + Math.max(ca, cb);
      const found = edges.get(key);
      if (found) found.count++;
      else edges.set(key, { count: 1, a, b });
    }
  }
  const out: number[] = [];
  for (const e of edges.values()) {
    if (e.count !== 1) continue;
    out.push(positions[e.a * 3]!, positions[e.a * 3 + 1]!, positions[e.a * 3 + 2]!, positions[e.b * 3]!, positions[e.b * 3 + 1]!, positions[e.b * 3 + 2]!);
  }
  // Of the kind of `positions`: a far body's outline stays 64-bit (render-origin.ts).
  const lines = xyzLike(positions, out.length);
  lines.set(out);
  return lines;
}
