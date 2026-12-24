// The marking that shows where a pasted copy was put (Ctrl+V): the target
// surface under the pointer tinted in the size of the copy's base, a dashed plane parallel to the ground when the copy went into free space, and a small
// cross at the anchor. This file decides WHAT is drawn and WHERE (pure, no three.js); three-paste-target.ts draws it.
//
// What it is not: no frame with handles around the bounding box and no translucent hull with a pick-up cursor (the copy is placed at once, the marking
// is only the target, drawn after the fact), and nothing that follows the pointer. The marking belongs to one paste and goes away by itself (the host
// takes it away, see clipboard/use-clipboard.ts).
import { cameraBasis, pixelsPerWorldAt, type Lens, type ViewState } from "./camera.ts";
import { add, cross, distance, dot, length, normalize, scale, sub, type Vec3 } from "./math.ts";

/** The size values of the marking: the arm of the cross (CSS px), the free-space plane against the copy's base, its smallest half size (mm). The tints come from the theme. */
/** `dashedGapPx`: how far the dashed outline of a part that was put in stands off its base on the screen, so it shows on the face around the part's foot. */
export const PASTE_TARGET_LOOK = { anchorArmPx: 6, planeScale: 2.4, planeMinHalfMm: 5, dashedGapPx: 7 } as const;

export interface PasteTargetData {
  /** "face": a body surface carries the copy; "plane": free space, the plane parallel to the ground through the original's anchor. */
  kind: "face" | "plane";
  /** The point of the surface (or of the plane) the copy's anchor went to, mm: the centre of the base and the place of the cross. */
  at: Vec3;
  /** Unit normal of the surface (the plane: +Z). */
  normal: Vec3;
  /** Unit vectors in the surface along which the base is measured (perpendicular to each other and to the normal), and the half sizes of the base along them (mm). */
  axisU: Vec3;
  axisV: Vec3;
  halfU: number;
  halfV: number;
  /** The outline of the base is dashed and stands a little off it: a part that was put in sits here. */
  dashed?: boolean;
}

export interface PasteTargetDrawing {
  /** The tinted base: two triangles (x y z per vertex). */
  footprint: number[];
  /** The outline of the base: four segments (x0 y0 z0 x1 y1 z1 ...). */
  footprintOutline: number[];
  /** Free space only: the larger plane as two triangles, and its dashed outline as four segments; empty for a face. */
  plane: number[];
  planeOutline: number[];
  /** The cross at the anchor: two segments facing the camera. */
  anchor: number[];
}

/**
 * The normal of the surface at a point of a triangle: the vertex normals of the mesh blended by the barycentric weights of the point (the smooth normal
 * of a curved face, the plane's normal on a flat one), and the geometric normal of the triangle when the mesh has none or they do not point anywhere.
 * `outwardFrom` is a point on the viewer's side (the camera): the normal is turned to face it, so a surface seen from its back still gives the side the
 * viewer looks at.
 */
export function surfaceNormalAt(positions: ArrayLike<number>, normals: ArrayLike<number> | null, indices: ArrayLike<number>, triangle: number, point: Vec3, outwardFrom: Vec3 | null): Vec3 {
  const ids = [indices[triangle * 3]!, indices[triangle * 3 + 1]!, indices[triangle * 3 + 2]!];
  const at = (i: number): Vec3 => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!];
  const [a, b, c] = [at(ids[0]!), at(ids[1]!), at(ids[2]!)];
  const geometric = cross(sub(b, a), sub(c, a));
  let n: Vec3 = length(geometric) > 0 ? normalize(geometric) : [0, 0, 1];
  if (normals && normals.length >= (Math.max(...ids) + 1) * 3) {
    // Barycentric weights of the point in the triangle.
    const v0 = sub(b, a), v1 = sub(c, a), v2 = sub(point, a);
    const d00 = dot(v0, v0), d01 = dot(v0, v1), d11 = dot(v1, v1), d20 = dot(v2, v0), d21 = dot(v2, v1);
    const denom = d00 * d11 - d01 * d01;
    if (Math.abs(denom) > 1e-18) {
      const v = (d11 * d20 - d01 * d21) / denom;
      const w = (d00 * d21 - d01 * d20) / denom;
      const u = 1 - v - w;
      const nv = (i: number): Vec3 => [normals[i * 3]!, normals[i * 3 + 1]!, normals[i * 3 + 2]!];
      const blended = add(add(scale(nv(ids[0]!), u), scale(nv(ids[1]!), v)), scale(nv(ids[2]!), w));
      // A blend that cancels out (a degenerate mesh) is no direction: the triangle's own normal stays.
      if (length(blended) > 1e-6) n = normalize(blended);
    }
  }
  if (outwardFrom && dot(n, sub(outwardFrom, point)) < 0) n = scale(n, -1);
  return n;
}

/**
 * Where a copy goes when it is put onto a surface at `point` with the outward unit normal `normal`, and no turning: its bounding box (half sizes `half`,
 * centre at the origin of the offset) rests on the tangent plane there. The centre of the box lies on the line through the point along the normal, at the
 * distance the box reaches along the normal (the sum of the half sizes weighted by the normal's components): the side of the box that faces the surface lies
 * on the tangent plane, and the box is on the free side of it for every tilt. For a face that is square to an axis this is the box standing on the face with
 * the centre of its base at the point; for a tilted face the box touches the plane with a corner or an edge instead of penetrating it, and on a convex
 * body it never cuts into the body at the point.
 */
export function restOffset(half: Vec3, normal: Vec3): number {
  const n = normalize(normal);
  return half[0] * Math.abs(n[0]) + half[1] * Math.abs(n[1]) + half[2] * Math.abs(n[2]);
}

/**
 * The directions and sizes of the base of a box resting on a surface with this normal: the two box axes that are least aligned with the normal, each
 * projected into the surface and made unit length, with the half sizes of the box along them. For a face square to an axis these are the other two axes
 * and the base is the box's real footprint; for a tilted face it is the same rectangle laid in the tangent plane (a drawing aid; the placement does not use it).
 */
export function baseOf(half: Vec3, normal: Vec3): { axisU: Vec3; axisV: Vec3; halfU: number; halfV: number } {
  const n = normalize(normal);
  const order = [0, 1, 2].sort((p, q) => Math.abs(n[p]!) - Math.abs(n[q]!) || p - q);
  // The axis most aligned with the normal is the one that faces the surface; the two others span the base.
  const [first, second] = [order[0]!, order[1]!];
  const unit = (i: number): Vec3 => [i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0];
  const inPlane = (axis: Vec3): Vec3 => {
    const flat = sub(axis, scale(n, dot(axis, n)));
    return length(flat) > 1e-9 ? normalize(flat) : axis;
  };
  const u = inPlane(unit(first));
  // The second axis is made perpendicular to the first inside the surface, so the base is a true rectangle whatever the tilt.
  const v = normalize(cross(n, u));
  return { axisU: u, axisV: v, halfU: half[first]!, halfV: half[second]! };
}

const corners = (at: Vec3, u: Vec3, v: Vec3, hu: number, hv: number): Vec3[] => [
  add(add(at, scale(u, -hu)), scale(v, -hv)),
  add(add(at, scale(u, hu)), scale(v, -hv)),
  add(add(at, scale(u, hu)), scale(v, hv)),
  add(add(at, scale(u, -hu)), scale(v, hv)),
];

const flat = (...points: Vec3[]): number[] => points.flatMap((p) => [p[0], p[1], p[2]]);
const quadTriangles = (c: Vec3[]): number[] => flat(c[0]!, c[1]!, c[2]!, c[0]!, c[2]!, c[3]!);
const quadOutline = (c: Vec3[]): number[] => flat(c[0]!, c[1]!, c[1]!, c[2]!, c[2]!, c[3]!, c[3]!, c[0]!);

/** What is drawn for this target in this view: the tinted base, the plane in free space and the cross (a constant size on the screen). */
export function drawPasteTarget(view: ViewState, lens: Lens, data: PasteTargetData): PasteTargetDrawing {
  const base = corners(data.at, data.axisU, data.axisV, data.halfU, data.halfV);
  let plane: number[] = [];
  let planeOutline: number[] = [];
  if (data.kind === "plane") {
    // Larger than the base, so the base reads as lying on it; at least a few mm so a tiny copy still shows a plane.
    const half = Math.max(Math.max(data.halfU, data.halfV) * PASTE_TARGET_LOOK.planeScale, PASTE_TARGET_LOOK.planeMinHalfMm);
    const p = corners(data.at, data.axisU, data.axisV, half, half);
    plane = quadTriangles(p);
    planeOutline = quadOutline(p);
  }
  const basis = cameraBasis(view);
  const depth = Math.max(1e-6, distance(basis.eye, data.at));
  const mmPerPx = 1 / Math.max(1e-9, pixelsPerWorldAt(view, lens, depth));
  const arm = PASTE_TARGET_LOOK.anchorArmPx * mmPerPx;
  // A base that is exactly the part's foot would hide its outline under the part's own edges; the dashed one stands a little off it.
  const gap = data.dashed ? PASTE_TARGET_LOOK.dashedGapPx * mmPerPx : 0;
  const ring = gap > 0 ? corners(data.at, data.axisU, data.axisV, data.halfU + gap, data.halfV + gap) : base;
  const anchor = flat(
    sub(data.at, scale(basis.right, arm)), add(data.at, scale(basis.right, arm)),
    sub(data.at, scale(basis.up, arm)), add(data.at, scale(basis.up, arm)),
  );
  return { footprint: quadTriangles(base), footprintOutline: quadOutline(ring), plane, planeOutline, anchor };
}
