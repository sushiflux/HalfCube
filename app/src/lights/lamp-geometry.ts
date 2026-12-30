// Where a lamp sits on its body, from the document and the bodies of the last rebuild: the face or the edge is found by its persistent name, as a step finds it.
// Everything here is in the coordinates of the body (mm); lights/world-lights.ts puts it where the body is shown.
//
// How a lamp stays in its place when the model changes. Together with the point its place stores three corners of the body. When these are found again at the same
// distances from each other, the body was moved as a whole and the point moves and turns with it. Otherwise the body has another shape: the point stays where it is,
// or, on a body without corners, beside the middle of its face. In the end it is brought back onto the face, so a lamp never hangs in the air or sits inside.
// Nothing is guessed when a name finds nothing: the lamp is missing and gives no light.
import { tupleOf } from "../assembly/doc-vectors.ts";
import { applyDirection, applyPlacement, composePlacements, invertPlacement, type Placement } from "../assembly/placement.ts";
import type { Lamp, LampEdge, LampMark, LampSeat, LampTarget } from "../document/types.ts";
import type { BodyView } from "../model/editors.ts";
import { isNamedBy, referenceName } from "../model/reference-names.ts";
import { add, cross, distance, dot, length, normalize, scale, sub, type Vec3 } from "../viewport/math.ts";
import { quatFromBasis } from "../viewport/rotation.ts";

/** A point or a direction as the document stores it, without a zero below zero: a file does not keep that. */
export const stored = ([x, y, z]: Vec3): { x: number; y: number; z: number } => ({ x: x + 0, y: y + 0, z: z + 0 });

/** What is read of a body. */
export type LampBody = Pick<BodyView, "id" | "faces" | "edges" | "vertices" | "mesh">;

/** Why a lamp gives no light although it is on: its body is not in the model, or that has no such face or edge any more. */
export type LampFault = "body" | "face" | "edge";

/** A point of a face and the direction out of the body there. */
export interface FacePoint {
  readonly point: Vec3;
  readonly normal: Vec3;
}

/** A straight piece of a strip: its middle, the unit vector along it, its length, and the direction it shines in. */
export interface StripPiece {
  readonly middle: Vec3;
  readonly along: Vec3;
  readonly length: number;
  readonly out: Vec3;
}

/** The most straight pieces a curved strip is made of. */
export const MAX_STRIP_PIECES = 16;
/** The corners count as moved together when their distances differ by no more than this (mm). */
const SAME_DISTANCE_MM = 1e-3;

/** A face or an edge by the name a reference stores: the exact name, the short one, or the only piece left of it. */
function partByName<P extends { name: string; refName?: string }>(parts: readonly P[], name: string): number {
  const exact = parts.findIndex((p) => isNamedBy(p, name));
  if (exact >= 0) return exact;
  const pieces = parts.flatMap((p, i) => (p.name.startsWith(`${name}#`) ? [i] : []));
  return pieces.length === 1 ? pieces[0]! : -1;
}

const pointAt = (values: ArrayLike<number>, i: number): Vec3 => [values[3 * i]!, values[3 * i + 1]!, values[3 * i + 2]!];

function* trianglesOf(body: LampBody, face: number): Generator<readonly [number, number, number]> {
  const { triangleStart, triangleCount } = body.faces[face]!;
  const { indices } = body.mesh;
  for (let t = triangleStart; t < triangleStart + triangleCount; t++) yield [indices[3 * t]!, indices[3 * t + 1]!, indices[3 * t + 2]!];
}

/** Which face of the body a lamp sits on, and which edge a strip runs along; -1: none. */
export const faceOfSeat = (body: LampBody, { face }: Pick<LampSeat, "face">): number => partByName(body.faces, face);
export const edgeOfLamp = (body: LampBody, { edge }: Pick<LampEdge, "edge">): number => partByName(body.edges, edge);

/** The middle of the surface of a face. */
function middleOf(body: LampBody, face: number): Vec3 {
  let sum: Vec3 = [0, 0, 0], total = 0;
  for (const [a, b, c] of trianglesOf(body, face)) {
    const p = pointAt(body.mesh.positions, a), q = pointAt(body.mesh.positions, b), r = pointAt(body.mesh.positions, c);
    const area = length(cross(sub(q, p), sub(r, p)));
    sum = add(sum, scale(add(p, add(q, r)), area / 3));
    total += area;
  }
  return total > 0 ? scale(sum, 1 / total) : sum;
}

/** The weights of the point of a triangle nearest to `p`. */
function nearestWeights(p: Vec3, a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return [1 - d1 / (d1 - d3), d1 / (d1 - d3), 0];
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return [1 - d2 / (d2 - d6), 0, d2 / (d2 - d6)];
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return [0, 1 - w, w];
  }
  const all = va + vb + vc;
  return all === 0 ? [1, 0, 0] : [va / all, vb / all, vc / all];
}

/** How far a triangle is away at least: the distance to the box around it. Asked for every triangle of a face, so it makes nothing. */
function leastAway(positions: ArrayLike<number>, a: number, b: number, c: number, p: Vec3): number {
  let sum = 0;
  for (let k = 0; k < 3; k++) {
    const u = positions[3 * a + k]!, v = positions[3 * b + k]!, w = positions[3 * c + k]!, at = p[k]!;
    const low = u < v ? (u < w ? u : w) : v < w ? v : w, high = u > v ? (u > w ? u : w) : v > w ? v : w;
    const off = at < low ? low - at : at > high ? at - high : 0;
    sum += off * off;
  }
  return Math.sqrt(sum);
}

/** The point of a face nearest to `p`; null for a face without triangles. */
export function nearestOnFace(body: LampBody, face: number, p: Vec3): FacePoint | null {
  const { positions, normals, indices } = body.mesh, { triangleStart, triangleCount } = body.faces[face]!;
  let best = Infinity, found: FacePoint | null = null;
  for (let t = triangleStart; t < triangleStart + triangleCount; t++) {
    // The little more: so that rounding never leaves out one that is as near.
    if (leastAway(positions, indices[3 * t]!, indices[3 * t + 1]!, indices[3 * t + 2]!, p) > best * (1 + 1e-9)) continue;
    const corners = [indices[3 * t]!, indices[3 * t + 1]!, indices[3 * t + 2]!];
    const [a, b, c] = corners.map((i) => pointAt(positions, i)) as [Vec3, Vec3, Vec3];
    const w = nearestWeights(p, a, b, c);
    const point = add(add(scale(a, w[0]), scale(b, w[1])), scale(c, w[2]));
    const away = distance(p, point);
    if (away >= best) continue;
    best = away;
    const mean = corners.reduce<Vec3>((sum, i, k) => add(sum, scale(pointAt(normals, i), w[k]!)), [0, 0, 0]);
    found = { point, normal: length(mean) > 1e-6 ? normalize(mean) : normalize(cross(sub(b, a), sub(c, a))) };
  }
  const plane = body.faces[face]?.plane;
  return found && plane ? { ...found, normal: tupleOf(plane.normal) } : found;
}

/** The placement whose axes follow three points, or null when they lie on one line. */
function placementOfCorners([a, b, c]: readonly [Vec3, Vec3, Vec3]): Placement | null {
  const u = sub(b, a), n = cross(u, sub(c, a));
  if (length(n) <= 1e-6 * length(u) * length(sub(c, a)) || length(n) === 0) return null;
  const x = normalize(u), z = normalize(n);
  return { move: a, turn: quatFromBasis(x, cross(z, x), z) };
}

/** How the body lies now in what it was when the marks were stored; null when its corners do not say. */
function motionOf(body: LampBody, marks: readonly LampMark[] | undefined): Placement | null {
  if (marks?.length !== 3) return null;
  const was = marks.map((m) => tupleOf(m.at)) as [Vec3, Vec3, Vec3];
  const now = marks.map((m) => body.vertices?.[partByName(body.vertices, m.vertex)]?.point);
  if (now.some((p) => p === undefined)) return null;
  const is = now.map((p) => tupleOf(p!)) as [Vec3, Vec3, Vec3];
  for (const [i, k] of [[0, 1], [1, 2], [2, 0]] as const) if (Math.abs(distance(was[i], was[k]) - distance(is[i], is[k])) > SAME_DISTANCE_MM) return null;
  // Unmoved is the common case and stays exact.
  if (was.every((p, i) => distance(p, is[i]!) <= SAME_DISTANCE_MM)) return { move: [0, 0, 0], turn: [0, 0, 0, 1] };
  const from = placementOfCorners(was), to = placementOfCorners(is);
  return from && to ? composePlacements(to, invertPlacement(from)) : null;
}

/** The smallest turn that brings one direction to another, for a vector. */
function turned(v: Vec3, from: Vec3, to: Vec3): Vec3 {
  const axis = cross(from, to), c = dot(from, to);
  if (length(axis) < 1e-9) return c > 0 ? v : scale(v, -1);
  return add(add(scale(v, c), cross(axis, v)), scale(axis, dot(axis, v) / (1 + c)));
}

const MIDDLES = new WeakMap<LampBody["mesh"], Map<number, { middle: Vec3; there: FacePoint | null }>>();

/** The middle of a face and the point of it nearest to that. The same for every lamp on it, so worked out once for a mesh. */
function middlePoint(body: LampBody, face: number): { middle: Vec3; there: FacePoint | null } {
  const known = MIDDLES.get(body.mesh) ?? new Map<number, { middle: Vec3; there: FacePoint | null }>();
  MIDDLES.set(body.mesh, known);
  let found = known.get(face);
  if (!found) {
    const middle = middleOf(body, face);
    known.set(face, (found = { middle, there: nearestOnFace(body, face, middle) }));
  }
  return found;
}

/** Where a lamp sits on its body now. */
export function seatPoint(body: LampBody, seat: LampSeat): FacePoint | null {
  const face = faceOfSeat(body, seat);
  if (face < 0) return null;
  const at = tupleOf(seat.at), moved = motionOf(body, seat.marks);
  if (moved) return nearestOnFace(body, face, applyPlacement(moved, at));
  if (seat.marks) return nearestOnFace(body, face, at);
  const { middle, there } = middlePoint(body, face);
  return there && nearestOnFace(body, face, add(middle, turned(sub(at, tupleOf(seat.middle)), normalize(tupleOf(seat.normal)), there.normal)));
}

/** The point of a target in the coordinates of its space: with a body, where that has it now. */
export function targetPoint(body: LampBody | undefined, target: LampTarget): Vec3 {
  const at = tupleOf(target.at), moved = body && motionOf(body, target.marks);
  return moved ? applyPlacement(moved, at) : at;
}

/** The directions out of the body at the faces that meet at points of an edge. Goes over every corner of every triangle for a few points, so it makes nothing on the way. */
function outwards(body: LampBody, points: readonly Vec3[]): Vec3[] {
  const { positions, normals, triangleFace, indices } = body.mesh;
  const size = Math.max(...points.map((p) => Math.max(Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]))), 1), near = 1e-5 * size;
  const [lowX, lowY, lowZ, highX, highY, highZ] = [Math.min, Math.max].flatMap((pick, i) => [0, 1, 2].map((axis) => pick(...points.map((p) => p[axis]!)) + (i === 0 ? -near : near))) as [number, number, number, number, number, number];
  const byPoint = points.map(() => new Map<number, Vec3>());
  for (let k = 0; k < 3 * triangleFace.length; k++) {
    const v = indices[k]!, x = positions[3 * v]!, y = positions[3 * v + 1]!, z = positions[3 * v + 2]!;
    if (x < lowX || x > highX || y < lowY || y > highY || z < lowZ || z > highZ) continue;
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!;
      if (Math.abs(x - p[0]) > near || Math.abs(y - p[1]) > near || Math.hypot(x - p[0], y - p[1], z - p[2]) > near) continue;
      const face = triangleFace[Math.floor(k / 3)]!;
      if (!byPoint[i]!.has(face)) byPoint[i]!.set(face, pointAt(normals, v));
    }
  }
  return byPoint.map((faces) => [...faces.values()].reduce<Vec3>((sum, n) => add(sum, n), [0, 0, 0]));
}

const PIECES = new WeakMap<LampBody["mesh"], Map<number, StripPiece[] | null>>();

/** The straight pieces of a strip along its edge now; null when the body has no such edge. The same for every strip on it, so worked out once for a mesh. */
export function stripPieces(body: LampBody, edge: Pick<LampEdge, "edge">): readonly StripPiece[] | null {
  const at = edgeOfLamp(body, edge);
  if (at < 0) return null;
  const known = PIECES.get(body.mesh) ?? new Map<number, StripPiece[] | null>();
  PIECES.set(body.mesh, known);
  let found = known.get(at);
  if (found === undefined) known.set(at, (found = piecesAlong(body, at)));
  return found;
}

function piecesAlong(body: LampBody, at: number): StripPiece[] | null {
  const { pointStart, pointCount, curve } = body.edges[at]!;
  const all = Array.from({ length: pointCount }, (_, i) => pointAt(body.mesh.edgePoints, pointStart + i));
  const pieces = Math.min(curve === "line" ? 1 : MAX_STRIP_PIECES, all.length - 1);
  if (pieces < 1) return null;
  const ends = Array.from({ length: pieces + 1 }, (_, i) => all[Math.round((i * (all.length - 1)) / pieces)]!);
  const outs = outwards(body, ends);
  const middle = all.reduce<Vec3>((sum, p) => add(sum, scale(p, 1 / all.length)), [0, 0, 0]);
  return ends.slice(1).flatMap((to, i) => {
    const from = ends[i]!, along = sub(to, from), size = length(along);
    if (size < 1e-9) return [];
    const unit = scale(along, 1 / size), centre = scale(add(from, to), 0.5);
    // At a corner of the body a third face joins in: only what is square to the edge counts.
    const square = (v: Vec3): Vec3 => sub(v, scale(unit, dot(v, unit)));
    const out = [square(add(outs[i]!, outs[i + 1]!)), square(sub(centre, middle)), cross(unit, Math.abs(unit[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])].find((v) => length(v) > 1e-6)!;
    return [{ middle: centre, along: unit, length: size, out: normalize(out) }];
  });
}

// ------------------------------------------------------------------------------------------------ storing a place

/** Three corners of the body far apart from each other, as marks; undefined when it has none that span a plane. */
function marksOf(body: LampBody): LampMark[] | undefined {
  const all = (body.vertices ?? []).map((v) => ({ name: referenceName(v), at: tupleOf(v.point) }));
  const first = all[0];
  if (!first) return undefined;
  const farthest = (by: (p: Vec3) => number) => all.reduce((best, v) => (by(v.at) > by(best.at) ? v : best), first);
  const second = farthest((p) => distance(p, first.at));
  const third = farthest((p) => length(cross(sub(second.at, first.at), sub(p, first.at))));
  if (!placementOfCorners([first.at, second.at, third.at])) return undefined;
  return [first, second, third].map((v) => ({ vertex: v.name, at: stored(v.at) }));
}

/** The place of a lamp at the point of a face nearest to `point`, to be stored; null when the body has no such face. Coordinates of the body. */
export function seatAt(body: LampBody, face: string, point: Vec3): Omit<LampSeat, "path"> | null {
  const at = partByName(body.faces, face), there = at < 0 ? null : nearestOnFace(body, at, point);
  if (!there) return null;
  const marks = marksOf(body);
  return { body: body.id, face: referenceName(body.faces[at]!), at: stored(there.point), normal: stored(there.normal), middle: stored(middleOf(body, at)), ...(marks ? { marks } : {}) };
}

/** A target on a body, to be stored. */
export function targetAt(body: LampBody, point: Vec3): Omit<LampTarget, "path"> {
  const marks = marksOf(body);
  return { body: body.id, at: stored(point), ...(marks ? { marks } : {}) };
}

/** The name a strip stores for an edge; null when the body has no such edge. */
export function edgeNameOf(body: LampBody, edge: string): string | null {
  const at = partByName(body.edges, edge);
  return at < 0 ? null : referenceName(body.edges[at]!);
}

/** What a lamp is on its body: a point of a face, or the pieces of a strip. */
export type LampOnBody = { readonly state: "ok"; readonly seat: FacePoint } | { readonly state: "ok"; readonly pieces: readonly StripPiece[] } | { readonly state: "missing"; readonly fault: LampFault };

const KNOWN = new WeakMap<LampBody["mesh"], WeakMap<object, LampOnBody>>();

/** Worked out once for a lamp on a mesh: neither is ever changed in place. */
export function lampOnBody(body: LampBody | undefined, lamp: Lamp): LampOnBody {
  if (!body) return { state: "missing", fault: "body" };
  const known = KNOWN.get(body.mesh) ?? new WeakMap<object, LampOnBody>();
  KNOWN.set(body.mesh, known);
  const place = lamp.kind === "strip" ? lamp.edge : lamp.seat;
  let found = known.get(place);
  if (!found) {
    if (lamp.kind === "strip") {
      const pieces = stripPieces(body, lamp.edge);
      found = pieces && pieces.length > 0 ? { state: "ok", pieces } : { state: "missing", fault: "edge" };
    } else {
      const seat = seatPoint(body, lamp.seat);
      found = seat ? { state: "ok", seat } : { state: "missing", fault: "face" };
    }
    known.set(place, found);
  }
  return found;
}

export const placedDirection = (at: Placement | undefined, v: Vec3): Vec3 => (at ? applyDirection(at, v) : v);
export const placedPoint = (at: Placement | undefined, p: Vec3): Vec3 => (at ? applyPlacement(at, p) : p);
/** A point of the 3D view in the coordinates of a body that is shown at this place. */
export const intoBody = (at: Placement | undefined, p: Vec3): Vec3 => (at ? applyPlacement(invertPlacement(at), p) : p);
