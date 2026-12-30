// Where a lamp shines on a copy that a pattern or a mirror step made of its body. Nothing of this is stored: the document has the one lamp on the original, and what it is
// on a copy follows from how the copy lies now.
//
// How a copy lies is read from both bodies: the engine names every corner, edge and face of a copy like that of the original with a word behind it (document/body-copies.ts),
// and points with the same name say how the original has to be moved, turned, mirrored and made larger to become the copy. So a copy that was moved later has its light
// where it is now. When a later step changed one of the two, the points that still fit together count; when too few do, nothing is guessed and the copy has no light.
import { add, cross, distance, dot, length, normalize, scale, sub, type Vec3 } from "../viewport/math.ts";
import type { BodyCopy } from "../document/body-copies.ts";
import type { Lamp } from "../document/types.ts";
import { edgeOfLamp, faceOfSeat, lampOnBody, nearestOnFace, stripPieces, type FacePoint, type LampBody, type LampOnBody } from "./lamp-geometry.ts";

/** What makes the copy of the original: a point p goes to `to` + size * turned(p - `from`). */
export interface CopyMotion {
  readonly from: Vec3;
  readonly to: Vec3;
  /** How much larger the copy is. */
  readonly size: number;
  /** Three directions of the original, square to each other, and what they are on the copy. */
  readonly axes: readonly (readonly [Vec3, Vec3])[];
}

export const copiedDirection = ({ axes }: CopyMotion, v: Vec3): Vec3 => axes.reduce<Vec3>((sum, [was, is]) => add(sum, scale(is, dot(v, was))), [0, 0, 0]);
export const copiedPoint = (m: CopyMotion, p: Vec3): Vec3 => add(m.to, scale(copiedDirection(m, sub(p, m.from)), m.size));

/** The same point on the original and on the copy. */
type Pair = readonly [Vec3, Vec3];
/** So many pairs are compared at most, and so many are tried one with the other when not all of them fit. */
const MAX_PAIRS = 64, MAX_TRIED = 12;
/** Two points are the same within this (mm), and within this share of the size of the body: the points of the edges are stored in 32 bits. */
const SAME_MM = 1e-3, SAME_SHARE = 1e-6;
/** Of points that do not all fit, at least so many have to: three always lie somehow. */
const MIN_FITTING = 4;

/** At most `most` of the numbers below `count`, evenly spread. */
const spread = (count: number, most: number): number[] => Array.from({ length: Math.min(count, most) }, (_, i) => (count <= most ? i : Math.floor((i * count) / most)));
const evenly = <T>(list: readonly T[], most: number): T[] => spread(list.length, most).map((i) => list[i]!);
const pointAt = (values: ArrayLike<number>, i: number): Vec3 => [values[3 * i]!, values[3 * i + 1]!, values[3 * i + 2]!];

/** The corners both have; points along the edges for a body without enough corners; for one without edges (a ball) points of its faces. */
function pairsOf(original: LampBody, copy: LampBody, suffix: string): Pair[] {
  const corners = new Map((copy.vertices ?? []).map((v) => [v.name, v.point]));
  const pairs = (original.vertices ?? []).flatMap(({ name, point: p }): Pair[] => {
    const q = corners.get(name + suffix);
    return q ? [[[p.x, p.y, p.z], [q.x, q.y, q.z]]] : [];
  });
  if (widest(pairs)) return evenly(pairs, MAX_PAIRS);
  const edges = new Map(copy.edges.map((e) => [e.name, e]));
  for (const { name, pointStart, pointCount } of original.edges) {
    const same = edges.get(name + suffix);
    if (same?.pointCount !== pointCount) continue;
    // Not the last one: of a closed edge it is the first again.
    for (const i of spread(pointCount - 1, 4)) pairs.push([pointAt(original.mesh.edgePoints, pointStart + i), pointAt(copy.mesh.edgePoints, same.pointStart + i)]);
  }
  if (widest(pairs)) return evenly(pairs, MAX_PAIRS);
  const faces = new Map(copy.faces.map((f) => [f.name, f]));
  for (const { name, triangleStart, triangleCount } of original.faces) {
    const same = faces.get(name + suffix);
    if (same?.triangleCount !== triangleCount) continue;
    for (const t of spread(triangleCount, 16)) pairs.push([middleOfTriangle(original, triangleStart + t), middleOfTriangle(copy, same.triangleStart + t)]);
  }
  return evenly(pairs, MAX_PAIRS);
}

/** The middle, because the corners of the triangles of a mirror image run the other way round. */
function middleOfTriangle({ mesh: { positions, indices } }: LampBody, t: number): Vec3 {
  return scale([0, 1, 2].reduce<Vec3>((sum, k) => add(sum, pointAt(positions, indices[3 * t + k]!)), [0, 0, 0]), 1 / 3);
}

/** Three pairs far apart from each other on the original; null when all lie on one line. */
function widest(pairs: readonly Pair[]): [Pair, Pair, Pair] | null {
  const first = pairs[0];
  if (!first) return null;
  const farthest = (by: (p: Vec3) => number): Pair => pairs.reduce((best, pair) => (by(pair[0]) > by(best[0]) ? pair : best), first);
  const second = farthest((p) => distance(p, first[0])), third = farthest((p) => length(cross(sub(second[0], first[0]), sub(p, first[0]))));
  return axesOf(first[0], second[0], third[0], 1) ? [first, second, third] : null;
}

/** Three directions square to each other that follow three points; the last one the other way round for `hand` -1. Null: the points lie on one line. */
function axesOf(a: Vec3, b: Vec3, c: Vec3, hand: 1 | -1): [Vec3, Vec3, Vec3] | null {
  const u = sub(b, a), n = cross(u, sub(c, a));
  if (length(n) === 0 || length(n) <= 1e-6 * length(u) * length(sub(c, a))) return null;
  const x = normalize(u), z = normalize(n);
  return [x, cross(z, x), scale(z, hand)];
}

function motionThrough([a, b, c]: readonly [Pair, Pair, Pair], mirrored: boolean): CopyMotion | null {
  const was = axesOf(a[0], b[0], c[0], 1), is = axesOf(a[1], b[1], c[1], mirrored ? -1 : 1);
  if (!was || !is) return null;
  const size = distance(a[1], b[1]) / distance(a[0], b[0]);
  // A copy of the same size stays exactly that.
  return { from: a[0], to: a[1], size: Math.abs(size - 1) < 1e-6 ? 1 : size, axes: was.map((v, i) => [v, is[i]!] as const) };
}

function motionBetween(original: LampBody, copy: LampBody, suffix: string, mirrored: boolean): CopyMotion | null {
  const pairs = pairsOf(original, copy, suffix), wide = widest(pairs);
  if (!wide) return null;
  const near = SAME_MM + SAME_SHARE * distance(wide[0][0], wide[1][0]);
  const fitting = (m: CopyMotion): number => pairs.reduce((n, [was, is]) => (distance(copiedPoint(m, was), is) <= near * Math.max(1, m.size) ? n + 1 : n), 0);
  let best = motionThrough(wide, mirrored), most = best ? fitting(best) : 0;
  if (most === pairs.length) return best;
  // A later step changed one of the two: what most of the points say.
  const tried = evenly(pairs, MAX_TRIED);
  for (let i = 0; i < tried.length; i++) for (let j = i + 1; j < tried.length; j++) for (let k = j + 1; k < tried.length; k++) {
    const motion = motionThrough([tried[i]!, tried[j]!, tried[k]!], mirrored), count = motion ? fitting(motion) : 0;
    if (count > most) [best, most] = [motion, count];
  }
  return most >= MIN_FITTING ? best : null;
}

const MOTIONS = new WeakMap<LampBody["mesh"], Map<string, { original: LampBody["mesh"]; motion: CopyMotion | null }>>();

/** What makes the copy of the original; null when that cannot be said. Worked out once for the two meshes. */
export function motionOfCopy(original: LampBody, copy: LampBody, { suffix, mirrored }: BodyCopy): CopyMotion | null {
  const known = MOTIONS.get(copy.mesh) ?? new Map<string, { original: LampBody["mesh"]; motion: CopyMotion | null }>();
  MOTIONS.set(copy.mesh, known);
  let found = known.get(suffix);
  if (found?.original !== original.mesh) known.set(suffix, (found = { original: original.mesh, motion: motionBetween(original, copy, suffix, mirrored) }));
  return found.motion;
}

// ------------------------------------------------------------------------------------------------ the place of a lamp

/** A name without the numbers of its pieces: a face can be cut before it is copied and after that, on the original and on the copy each in its own way. */
const uncut = (name: string): string => name.replace(/#\d+/g, "");

type Parts = { readonly faces: ReadonlyMap<string, readonly number[]>; readonly edges: ReadonlyMap<string, readonly number[]> };
const PARTS = new WeakMap<LampBody["mesh"], Parts>();
function partsOf(body: LampBody): Parts {
  const byName = (parts: readonly { name: string }[]): ReadonlyMap<string, readonly number[]> => {
    const out = new Map<string, number[]>();
    parts.forEach(({ name }, i) => (out.get(uncut(name)) ?? out.set(uncut(name), []).get(uncut(name))!).push(i));
    return out;
  };
  let known = PARTS.get(body.mesh);
  if (!known) PARTS.set(body.mesh, (known = { faces: byName(body.faces), edges: byName(body.edges) }));
  return known;
}

/** What a lamp is on a copy: like LampOnBody, with how the copy was made. */
export type LampOnCopy = { readonly motion: CopyMotion; readonly on: Extract<LampOnBody, { state: "ok" }> };

const KNOWN = new WeakMap<LampBody["mesh"], WeakMap<object, { original: LampBody["mesh"]; suffix: string; there: LampOnCopy | null }>>();

/** The lamp of the original on a copy of it. Null: the lamp has lost its place there, or the copy has no such face or edge. */
export function lampOnCopy(original: LampBody, copy: LampBody, made: BodyCopy, lamp: Lamp): LampOnCopy | null {
  const known = KNOWN.get(copy.mesh) ?? new WeakMap<object, { original: LampBody["mesh"]; suffix: string; there: LampOnCopy | null }>();
  KNOWN.set(copy.mesh, known);
  const place = lamp.kind === "strip" ? lamp.edge : lamp.seat;
  let found = known.get(place);
  if (found?.original !== original.mesh || found.suffix !== made.suffix) known.set(place, (found = { original: original.mesh, suffix: made.suffix, there: placeOnCopy(original, copy, made, lamp) }));
  return found.there;
}

function placeOnCopy(original: LampBody, copy: LampBody, made: BodyCopy, lamp: Lamp): LampOnCopy | null {
  const there = lampOnBody(original, lamp), motion = there.state === "ok" ? motionOfCopy(original, copy, made) : null;
  if (there.state !== "ok" || !motion) return null;
  const alike = (parts: ReadonlyMap<string, readonly number[]>, name: string): readonly number[] => parts.get(uncut(name) + made.suffix) ?? [];
  if ("pieces" in there) {
    if (lamp.kind !== "strip") return null;
    const middle = there.pieces[Math.floor(there.pieces.length / 2)]!.middle, at = copiedPoint(motion, middle);
    let pieces: ReturnType<typeof stripPieces> = null, least = Infinity;
    for (const i of alike(partsOf(copy).edges, original.edges[edgeOfLamp(original, lamp.edge)]!.name)) {
      const own = stripPieces(copy, { edge: copy.edges[i]!.name }), away = Math.min(...(own ?? []).map((p) => distance(p.middle, at)));
      if (own && away < least) [pieces, least] = [own, away];
    }
    return pieces && { motion, on: { state: "ok", pieces } };
  }
  if (lamp.kind === "strip") return null;
  const at = copiedPoint(motion, there.seat.point);
  let seat: FacePoint | null = null;
  for (const i of alike(partsOf(copy).faces, original.faces[faceOfSeat(original, lamp.seat)]!.name)) {
    const point = nearestOnFace(copy, i, at);
    if (point && (!seat || distance(point.point, at) < distance(seat.point, at))) seat = point;
  }
  return seat && { motion, on: { state: "ok", seat } };
}
