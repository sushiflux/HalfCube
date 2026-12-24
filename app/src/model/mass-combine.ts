// Mass properties of several bodies put together: the centre, the inertia tensor about it (parallel axis theorem) and the principal moments with
// their axes. Pure functions on plain numbers, no document and no model, so the centre-of-mass analysis and anything that weighs bodies with a
// density use the same one.
//
// What a body gives: its volume, its centre and its inertia tensor about that centre at density 1 (what the engine sends per body). A part may carry a
// density of its own (default 1); then everything weighted below is mass, not volume:
//   weight   w = volume * density      (mm^3 at density 1, the mass when the density is in mass per mm^3)
//   centre   c = sum(w_i * c_i) / sum(w_i)
//   inertia  about c = sum(density_i * I_i) + sum(w_i * (|d_i|^2 * E - d_i d_i^T)),   d_i = c_i - c
// The result is in the unit of the weights times mm^2 (mm^5 at density 1). The units of the density and the display units are the caller's business.
//
// Sign of the tensor, as the engine sends it: xx = integral of (y^2 + z^2), and the products are the tensor entries, so xy = -integral of x*y.
// The parallel axis term has the same signs: xy gets -w * dx * dy.
import { applyDirection, applyPlacement, type Placement } from "../assembly/placement.ts";
import type { InertiaTensor, Vec3 } from "../engine/generated/protocol.ts";

/** One body to put together. */
export interface MassPart {
  /** mm^3. */
  readonly volume: number;
  /** Centre of volume, model coordinates, mm. */
  readonly centre: Vec3;
  /** About `centre`, axes along X, Y, Z, density 1 (mm^5), the signs of the file header. */
  readonly inertia: InertiaTensor;
  /** The density of this part in whatever unit the caller weighs with; absent: 1 (equal density, the centre of volume). */
  readonly density?: number;
}

/**
 * The same part somewhere else: its centre is moved with it, its tensor is turned (R I R^T, the axes stay those of the document). The volume and the density
 * stay. With the signs of the file header the tensor is a plain symmetric matrix, so the products need no care of their own.
 */
export function placedPart(part: MassPart, at: Placement | undefined): MassPart {
  if (!at) return part;
  const [x, y, z] = applyPlacement(at, [part.centre.x, part.centre.y, part.centre.z]);
  // The columns of R: where the axes of the part point now.
  const axes = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const).map((axis) => applyDirection(at, axis));
  const i = matrixOf(part.inertia);
  const entry = (r: 0 | 1 | 2, c: 0 | 1 | 2): number => {
    let sum = 0;
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) sum += axes[j]![r] * i[j]![k]! * axes[k]![c];
    return sum;
  };
  return { ...part, centre: { x, y, z }, inertia: { xx: entry(0, 0), yy: entry(1, 1), zz: entry(2, 2), xy: entry(0, 1), xz: entry(0, 2), yz: entry(1, 2) } };
}

/** The parts put together. */
export interface MassTotal {
  /** Sum of the volumes, mm^3. */
  readonly volume: number;
  /** Sum of volume * density: the volume itself at density 1. */
  readonly weight: number;
  readonly centre: Vec3;
  /** About `centre`, axes along X, Y, Z, in weight * mm^2. */
  readonly inertia: InertiaTensor;
}

/** Whether a part can be weighed: a finite positive volume, a finite centre and tensor, a finite positive density when it has one. */
export function isWeighable(part: MassPart): boolean {
  const { x, y, z } = part.centre;
  const t = part.inertia;
  const finite = [part.volume, x, y, z, t.xx, t.yy, t.zz, t.xy, t.xz, t.yz].every(Number.isFinite);
  const density = part.density ?? 1;
  return finite && part.volume > 0 && Number.isFinite(density) && density > 0;
}

/**
 * The parts put together; null when there is nothing to weigh (no part, or none that isWeighable). A part that cannot be weighed is left out here,
 * so a caller that wants to name it asks isWeighable first.
 */
export function combineMass(parts: readonly MassPart[]): MassTotal | null {
  const used = parts.filter(isWeighable);
  if (used.length === 0) return null;
  let volume = 0;
  let weight = 0;
  let cx = 0, cy = 0, cz = 0;
  for (const p of used) {
    const w = p.volume * (p.density ?? 1);
    volume += p.volume;
    weight += w;
    cx += w * p.centre.x;
    cy += w * p.centre.y;
    cz += w * p.centre.z;
  }
  const centre: Vec3 = { x: cx / weight, y: cy / weight, z: cz / weight };
  let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0;
  for (const p of used) {
    const density = p.density ?? 1;
    const w = p.volume * density;
    const dx = p.centre.x - centre.x, dy = p.centre.y - centre.y, dz = p.centre.z - centre.z;
    xx += density * p.inertia.xx + w * (dy * dy + dz * dz);
    yy += density * p.inertia.yy + w * (dx * dx + dz * dz);
    zz += density * p.inertia.zz + w * (dx * dx + dy * dy);
    xy += density * p.inertia.xy - w * dx * dy;
    xz += density * p.inertia.xz - w * dx * dz;
    yz += density * p.inertia.yz - w * dy * dz;
  }
  return { volume, weight, centre, inertia: { xx, yy, zz, xy, xz, yz } };
}

/** How many of the three principal moments are equal (within rounding): their axes are then not unique. */
export type MomentSymmetry = "none" | "two" | "all";

export interface PrincipalAxes {
  /** The principal moments, smallest first. */
  readonly moments: readonly [number, number, number];
  /** The unit axes belonging to the moments, in the same order; together a right-handed frame. */
  readonly axes: readonly [Vec3, Vec3, Vec3];
  /**
   * "two": two moments are equal, so any axis in the plane of those two is as good as the one given (the third axis is unique);
   * "all": all three are equal (a sphere, a cube): every axis is principal and the given ones are the model axes.
   */
  readonly symmetry: MomentSymmetry;
}

/** Two principal moments count as equal when they differ by no more than this share of the largest. */
export const EQUAL_MOMENT_TOLERANCE = 1e-9;

type Matrix = number[][];

const at = (m: Matrix, i: number, j: number): number => m[i]![j]!;
const put = (m: Matrix, i: number, j: number, value: number): void => {
  m[i]![j] = value;
};

/** The tensor as the symmetric matrix of the physics: the diagonal as it is, the products as they are stored (they already carry the minus sign). */
const matrixOf = (t: InertiaTensor): Matrix => [
  [t.xx, t.xy, t.xz],
  [t.xy, t.yy, t.yz],
  [t.xz, t.yz, t.zz],
];

/**
 * The principal moments and axes of an inertia tensor: the eigenvalues and eigenvectors of the symmetric matrix, by Jacobi rotations (exact enough for
 * a 3x3 matrix, and a diagonal matrix is returned as it is, so equal moments keep the model axes). Smallest moment first; each axis points so that its
 * component of the largest size is positive, and the third axis is the cross product of the first two (a right-handed frame).
 */
export function principalAxes(tensor: InertiaTensor): PrincipalAxes {
  const a = matrixOf(tensor);
  // v holds the eigenvectors as columns; it starts as the identity and collects the rotations.
  const v: Matrix = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const scale = Math.max(Math.abs(at(a, 0, 0)), Math.abs(at(a, 1, 1)), Math.abs(at(a, 2, 2)), Math.abs(at(a, 0, 1)), Math.abs(at(a, 0, 2)), Math.abs(at(a, 1, 2)));
  for (let sweep = 0; sweep < 32; sweep++) {
    const off = Math.abs(at(a, 0, 1)) + Math.abs(at(a, 0, 2)) + Math.abs(at(a, 1, 2));
    if (off <= 1e-300 || off <= scale * 1e-18) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]] as const) {
      const apq = at(a, p, q);
      if (apq === 0) continue;
      // The rotation by the angle that zeroes a[p][q] (the stable form: t = sgn(theta) / (|theta| + sqrt(theta^2 + 1))).
      const theta = (at(a, q, q) - at(a, p, p)) / (2 * apq);
      const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      // The columns p and q of the matrix, then its rows p and q, then the columns of the eigenvector matrix: A becomes P^T A P and V becomes V P.
      for (let k = 0; k < 3; k++) {
        const akp = at(a, k, p), akq = at(a, k, q);
        put(a, k, p, c * akp - s * akq);
        put(a, k, q, s * akp + c * akq);
      }
      for (let k = 0; k < 3; k++) {
        const apk = at(a, p, k), aqk = at(a, q, k);
        put(a, p, k, c * apk - s * aqk);
        put(a, q, k, s * apk + c * aqk);
      }
      for (let k = 0; k < 3; k++) {
        const vkp = at(v, k, p), vkq = at(v, k, q);
        put(v, k, p, c * vkp - s * vkq);
        put(v, k, q, s * vkp + c * vkq);
      }
    }
  }
  const order = [0, 1, 2].sort((i, j) => at(a, i, i) - at(a, j, j) || i - j);
  const moments: [number, number, number] = [at(a, order[0]!, order[0]!), at(a, order[1]!, order[1]!), at(a, order[2]!, order[2]!)];
  const columns = order.map((i): [number, number, number] => [at(v, 0, i), at(v, 1, i), at(v, 2, i)]);
  const first = pointing(columns[0]!);
  const second = pointing(columns[1]!);
  // A right-handed frame: the third axis is not taken from the iteration but from the first two, so a mirrored frame cannot come out.
  const third: [number, number, number] = [first[1] * second[2] - first[2] * second[1], first[2] * second[0] - first[0] * second[2], first[0] * second[1] - first[1] * second[0]];
  const axes: [Vec3, Vec3, Vec3] = [first, second, third].map(([x, y, z]) => ({ x: x + 0, y: y + 0, z: z + 0 })) as [Vec3, Vec3, Vec3];
  const largest = Math.max(Math.abs(moments[0]), Math.abs(moments[2]));
  const tol = EQUAL_MOMENT_TOLERANCE * largest;
  const near01 = moments[1] - moments[0] <= tol;
  const near12 = moments[2] - moments[1] <= tol;
  const symmetry: MomentSymmetry = near01 && near12 ? "all" : near01 || near12 ? "two" : "none";
  return { moments, axes, symmetry };
}

/** The unit vector turned so that its component of the largest size is positive (the first of equal sizes wins): the same tensor always gives the same axes. */
function pointing(axis: readonly [number, number, number]): [number, number, number] {
  let big = 0;
  for (let k = 1; k < 3; k++) if (Math.abs(axis[k]!) > Math.abs(axis[big]!) + 1e-12) big = k;
  const sign = axis[big]! < 0 ? -1 : 1;
  const length = Math.hypot(axis[0], axis[1], axis[2]) || 1;
  return [(axis[0] * sign) / length, (axis[1] * sign) / length, (axis[2] * sign) / length];
}

/** The moment of inertia about a line through the centre in the direction `axis` (any length): the quadratic form of the tensor (its products already carry their sign). */
export function momentAbout(tensor: InertiaTensor, axis: Vec3): number {
  const length = Math.hypot(axis.x, axis.y, axis.z);
  if (!(length > 0)) return Number.NaN;
  const x = axis.x / length, y = axis.y / length, z = axis.z / length;
  return tensor.xx * x * x + tensor.yy * y * y + tensor.zz * z * z + 2 * (tensor.xy * x * y + tensor.xz * x * z + tensor.yz * y * z);
}
