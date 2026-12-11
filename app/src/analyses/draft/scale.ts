// The look of the draft angle display: the angle between a wall and the pull direction, in three bands. The angle of a point is 90 degrees minus the angle
// between its normal and the pull direction, so a wall along the pull direction has 0, a wall that opens in the pull direction a positive angle (the part can be
// drawn out of the mould there) and a wall that leans against it a negative one (an undercut). The colours follow this angle alone: faces are not sorted into
// kinds and no parting line is derived. Pure functions, tested in Node.
import { DRAFT_COLOURS } from "../../theme/analysis-scales.ts";
import type { AnalysisScale } from "../../viewport/types.ts";
import type { Vec3 } from "../../document/types.ts";

/** Three bands, darkest first: against the pull direction (below minus the wanted draft), too little draft, enough draft. One object each: the colours are uploaded once. */
export const DRAFT_SCALE_3: AnalysisScale = { kind: "bands", colours: [DRAFT_COLOURS.against, DRAFT_COLOURS.short, DRAFT_COLOURS.enough] };
/** Two bands for a wanted draft of 0: against, and not against. */
export const DRAFT_SCALE_2: AnalysisScale = { kind: "bands", colours: [DRAFT_COLOURS.against, DRAFT_COLOURS.enough] };

/** A wanted draft below this (degrees) is "none": the angles of a wall along the pull direction differ from 0 by rounding and must not count as an undercut. */
export const DRAFT_NOISE_DEG = 0.01;

export type DraftBand = "against" | "short" | "enough";

export interface DraftScale {
  readonly scale: AnalysisScale;
  /** The ends of the bands: equal bands, so the edges between them lie at the wanted draft (and its negative). */
  readonly range: { readonly lo: number; readonly hi: number };
  /** The edges between the bands, from the lowest: minus the wanted draft and the wanted draft, or the one edge of two bands. */
  readonly edges: readonly number[];
}

/** The scale for a wanted draft in degrees. */
export function draftScaleFor(minAngle: number): DraftScale {
  if (!(minAngle >= DRAFT_NOISE_DEG)) {
    // Two equal bands from -2 e to 0 put their edge at -e: a wall along the pull direction (0, give or take rounding) is not against it.
    return { scale: DRAFT_SCALE_2, range: { lo: -2 * DRAFT_NOISE_DEG, hi: 0 }, edges: [-DRAFT_NOISE_DEG] };
  }
  return { scale: DRAFT_SCALE_3, range: { lo: -3 * minAngle, hi: 3 * minAngle }, edges: [-minAngle, minAngle] };
}

/** The band of an angle (what the colour of a point is), for the legend and the tests; the edge belongs to the band above it. */
export function draftBand(angle: number, minAngle: number): DraftBand {
  const { edges } = draftScaleFor(minAngle);
  if (angle < edges[0]!) return "against";
  return edges.length === 2 && angle < edges[1]! ? "short" : "enough";
}

/** The draft angle in degrees of every point, from the unit normals (x y z per point): asin(n . d). Points with a normal that has no direction get 0. */
export function draftAngles(normals: ArrayLike<number>, pull: Vec3): Float32Array {
  const length = Math.hypot(pull.x, pull.y, pull.z);
  const out = new Float32Array(Math.floor(normals.length / 3));
  if (!(length > 0)) return out;
  const dx = pull.x / length, dy = pull.y / length, dz = pull.z / length;
  for (let i = 0; i < out.length; i++) {
    const nx = normals[i * 3]!, ny = normals[i * 3 + 1]!, nz = normals[i * 3 + 2]!;
    const n = Math.hypot(nx, ny, nz);
    if (!(n > 0)) continue;
    out[i] = (Math.asin(Math.max(-1, Math.min(1, (nx * dx + ny * dy + nz * dz) / n))) * 180) / Math.PI;
  }
  return out;
}

/** The pull direction of an entry as a unit vector, turned round when the entry says flip; null when `direction` has no length. */
export function pullOf(direction: Vec3, flip: boolean): Vec3 | null {
  const length = Math.hypot(direction.x, direction.y, direction.z);
  if (!(length > 1e-12) || !Number.isFinite(length)) return null;
  const s = (flip ? -1 : 1) / length;
  return { x: direction.x * s, y: direction.y * s, z: direction.z * s };
}
