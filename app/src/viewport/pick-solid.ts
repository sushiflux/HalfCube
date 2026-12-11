// What a ray meets of a body: the triangles of its mesh on the side a section shows, and the closed cut. Plain arithmetic, tested in Node.
//
// The mesh stays whole: the section only shortens the ray to the part that runs on the shown side. So neither a new place of the plane nor a large body costs
// anything before the next pick, and the tree of a large mesh (mesh-tree.ts) serves every place of the plane.
import type { Ray } from "./camera.ts";
import { rayTree, rayTreeAll, type MeshTree } from "./mesh-tree.ts";
import { dot, sub, type Bounds } from "./math.ts";
import { rayHitsBounds, rayMesh, rayMeshAll, WHOLE_RAY, type RayRange } from "./picking.ts";
import { CAP_FACE, cutTolerance, type CutPlane, type Outline } from "./section-clip.ts";
import type { BodyData } from "./types.ts";

/** A body as a ray sees it. */
export interface SolidTarget {
  readonly mesh: Pick<BodyData, "positions" | "indices" | "faceIds">;
  readonly bounds: Bounds;
  readonly tree: MeshTree | null;
  /** The section that cuts the body and what closes the cut (null: nothing does); absent for a whole body. */
  readonly cut: { readonly plane: CutPlane; readonly outline: Outline | null } | null;
}

export interface SolidHit {
  /** The distance along the ray. */
  readonly t: number;
  /** The triangle of the whole mesh; -1 on the closed cut. */
  readonly triangle: number;
  /** The engine's face; CAP_FACE on the closed cut. */
  readonly faceId: number;
}

/** The part of a ray on the shown side of a section; null when all of it is hidden. */
export function shownRange(ray: Ray, plane: CutPlane, tolerance: number): RayRange | null {
  // A point counts as hidden from `tolerance` before the plane on (section-clip.ts).
  const start = dot(sub(ray.origin, plane.point), plane.normal) + tolerance;
  const along = dot(ray.dir, plane.normal);
  if (along === 0) return start < 0 ? WHOLE_RAY : null;
  const meets = -start / along;
  if (along > 0) return meets > 0 ? { from: 0, to: meets } : null;
  return { from: Math.max(0, meets), to: Infinity };
}

/** Where the ray meets the closed cut. */
function capHit(ray: Ray, plane: CutPlane, outline: Outline): SolidHit | null {
  const along = dot(ray.dir, plane.normal);
  if (Math.abs(along) < 1e-12) return null;
  const t = dot(sub(plane.point, ray.origin), plane.normal) / along;
  if (!(t > 0)) return null;
  const rel = [0, 1, 2].map((k) => ray.origin[k]! + ray.dir[k]! * t - outline.anchor[k]!) as [number, number, number];
  const x = dot(rel, outline.u), y = dot(rel, outline.v);
  const { fill } = outline;
  for (let i = 0; i < fill.length; i += 6) {
    const ax = fill[i]!, ay = fill[i + 1]!, bx = fill[i + 2]!, by = fill[i + 3]!, cx = fill[i + 4]!, cy = fill[i + 5]!;
    // The corners run counter-clockwise: a point inside is on the left of every side.
    if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0 && (cx - bx) * (y - by) - (cy - by) * (x - bx) >= 0 && (ax - cx) * (y - cy) - (ay - cy) * (x - cx) >= 0) return { t, triangle: -1, faceId: CAP_FACE };
  }
  return null;
}

/** The nearest surface of a body on the ray. */
export function nearestHit(ray: Ray, target: SolidTarget): SolidHit | null {
  const { mesh, bounds, tree, cut } = target;
  if (!rayHitsBounds(ray, bounds)) return null;
  const range = cut ? shownRange(ray, cut.plane, cutTolerance(bounds)) : WHOLE_RAY;
  const hit = range && (tree ? rayTree(tree, ray, range) : rayMesh(ray, mesh.positions, mesh.indices, range));
  const cap = cut?.outline ? capHit(ray, cut.plane, cut.outline) : null;
  if (cap && (!hit || cap.t < hit.t)) return cap;
  return hit && { t: hit.t, triangle: hit.triangle, faceId: mesh.faceIds[hit.triangle]! };
}

/** Every surface of a body on the ray, nearest first. */
export function allHits(ray: Ray, target: SolidTarget): SolidHit[] {
  const { mesh, bounds, tree, cut } = target;
  if (!rayHitsBounds(ray, bounds)) return [];
  const range = cut ? shownRange(ray, cut.plane, cutTolerance(bounds)) : WHOLE_RAY;
  const found = range ? (tree ? rayTreeAll(tree, ray, range) : rayMeshAll(ray, mesh.positions, mesh.indices, range)) : [];
  const hits = found.map((h): SolidHit => ({ t: h.t, triangle: h.triangle, faceId: mesh.faceIds[h.triangle]! }));
  const cap = cut?.outline ? capHit(ray, cut.plane, cut.outline) : null;
  return cap ? [...hits, cap].sort((a, b) => a.t - b.t) : hits;
}
