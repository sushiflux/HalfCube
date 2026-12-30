// The flat faces that none of the six sides shows in their true size, and which of them lies under a place of a view: seen from its edge it is a line, otherwise an
// area. For choosing what an auxiliary view looks at. Places are mm of the model in the picture of the view. Pure functions.
import { isPlainView } from "../../../../document/drawings.ts";
import type { DrawingBodyRef, DrawingView, Vec3 } from "../../../../document/types.ts";
import { tupleOf, quatOf, xyzOf } from "../../../../assembly/doc-vectors.ts";
import { applyPlacement } from "../../../../assembly/placement.ts";
import { quatRotate } from "../../../../viewport/rotation.ts";
import { sideShowing } from "../../../../drawing/auxiliary.ts";
import { entryOf } from "../../../../drawing/requests.ts";
import type { ShownEntry } from "../../../../drawing/shown.ts";
import { basisOf, toView, type ViewPoint } from "../../../../drawing/viewspace.ts";
import type { BodyMeshView, BodyView } from "../../../../model/editors.ts";

type Corner = ViewPoint & { readonly w: number };
type Triangle = readonly [Corner, Corner, Corner];

export interface SlantedFace {
  readonly view: string;
  readonly at: DrawingBodyRef;
  readonly face: string;
  /** From the face to the eye that looks straight at it, of length 1. */
  readonly towards: Vec3;
  /** The view shows it as a line. */
  readonly edgeOn: boolean;
  readonly triangles: readonly Triangle[];
}

/** The triangles of one face of a body, how far they reach and how near to the eye they come. */
interface Group {
  readonly triangles: Triangle[];
  minU: number;
  minV: number;
  maxU: number;
  maxV: number;
  maxW: number;
}

/** A body a view shows. Its box is at least as large as the body; its triangles are only worked out when a place comes to lie on the box. */
interface SlantedBody {
  readonly low: ViewPoint;
  readonly high: ViewPoint;
  /** Nothing of the body is nearer to the eye than this. */
  readonly front: number;
  readonly groups: () => ReadonlyMap<number, Group>;
  /** Its faces among those of the view, each with the number of its group. */
  readonly faces: readonly (readonly [number, SlantedFace])[];
}

/** Everything of a view that is needed to say what lies under a place. */
export interface SlantedView {
  /** Body by body, in the order of the bodies. */
  readonly faces: readonly SlantedFace[];
  /** The bodies the view shows, for what stands in front of a face. */
  readonly bodies: readonly SlantedBody[];
}

/** A face turned from the sight by less than this counts as seen from its edge. */
const EDGE_ON = 1e-4;
/** What lies this near in front of a face, in mm, still belongs to its own border. */
const IN_FRONT = 1e-2;

const refOf = ({ body, path }: ShownEntry): DrawingBodyRef => ({ body, ...(path.length > 0 ? { path: [...path] } : {}) });

export const canShowSlanted = (view: DrawingView): boolean => !view.off && isPlainView(view) && view.kind !== "pictorial" && !view.shorten;

/** What a mesh has whatever view looks at it and wherever it stands: its box, and which triangles make up which face. */
interface MeshShape {
  /** Lowest and highest x, y and z. */
  readonly reach: readonly [number, number, number, number, number, number];
  readonly byFace: ReadonlyMap<number, readonly number[]>;
}

const shapes = new WeakMap<BodyMeshView, MeshShape>();

function shapeOf(mesh: BodyMeshView): MeshShape {
  let shape = shapes.get(mesh);
  if (shape) return shape;
  const { positions, triangleFace } = mesh;
  const reach: [number, number, number, number, number, number] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < positions.length; i += 3) {
    for (const axis of [0, 1, 2] as const) {
      const at = positions[i + axis]!;
      if (at < reach[axis]) reach[axis] = at;
      if (at > reach[axis + 3]!) reach[axis + 3] = at;
    }
  }
  const byFace = new Map<number, number[]>();
  for (let t = 0; t < triangleFace.length; t++) {
    const of = byFace.get(triangleFace[t]!);
    if (of) of.push(t);
    else byFace.set(triangleFace[t]!, [t]);
  }
  shape = { reach, byFace };
  shapes.set(mesh, shape);
  return shape;
}

type Stand = Parameters<typeof applyPlacement>[0] | null;

/** The triangles of a body as the view sees them, face by face. */
function groupsOf({ positions, indices }: BodyMeshView, byFace: MeshShape["byFace"], cornerAt: (x: number, y: number, z: number) => Corner): ReadonlyMap<number, Group> {
  const corners: Corner[] = [];
  for (let i = 0; i + 2 < positions.length; i += 3) corners.push(cornerAt(positions[i]!, positions[i + 1]!, positions[i + 2]!));
  const groups = new Map<number, Group>();
  for (const [face, numbers] of byFace) {
    const group: Group = { triangles: [], minU: Infinity, minV: Infinity, maxU: -Infinity, maxV: -Infinity, maxW: -Infinity };
    for (const t of numbers) {
      const triangle: Triangle = [corners[indices[3 * t]!]!, corners[indices[3 * t + 1]!]!, corners[indices[3 * t + 2]!]!];
      group.triangles.push(triangle);
      for (const { u, v, w } of triangle) {
        if (u < group.minU) group.minU = u;
        if (v < group.minV) group.minV = v;
        if (u > group.maxU) group.maxU = u;
        if (v > group.maxV) group.maxV = v;
        if (w > group.maxW) group.maxW = w;
      }
    }
    groups.set(face, group);
  }
  return groups;
}

export function slantedOf(view: DrawingView, shown: readonly ShownEntry[], models: readonly BodyView[]): SlantedView {
  if (!isPlainView(view) || !canShowSlanted(view)) return { faces: [], bodies: [] };
  const basis = basisOf(view.kind), omitted = new Set(view.omitted.map((o) => entryOf(o.at, shown)));
  const byId = new Map(models.map((b) => [b.id, b]));
  const faces: SlantedFace[] = [], bodies: SlantedBody[] = [];
  for (const [index, entry] of shown.entries()) {
    const body = byId.get(entry.body);
    if (!body || omitted.has(index) || body.mesh.triangleFace.length === 0) continue;
    const { mesh } = body, { reach, byFace } = shapeOf(mesh);
    const place: Stand = entry.place ? { move: tupleOf(entry.place.move), turn: quatOf(entry.place.turn) } : null;
    const cornerAt = (x: number, y: number, z: number): Corner => toView(basis, xyzOf(place ? applyPlacement(place, [x, y, z]) : [x, y, z]));
    // The corners of the box of the mesh, moved with the body: what they span holds the body.
    const low = { u: Infinity, v: Infinity }, high = { u: -Infinity, v: -Infinity };
    let front = -Infinity;
    for (let i = 0; i < 8; i++) {
      const { u, v, w } = cornerAt(reach[i & 1 ? 3 : 0], reach[i & 2 ? 4 : 1], reach[i & 4 ? 5 : 2]);
      [low.u, low.v, high.u, high.v, front] = [Math.min(low.u, u), Math.min(low.v, v), Math.max(high.u, u), Math.max(high.v, v), Math.max(front, w)];
    }
    let made: ReadonlyMap<number, Group> | undefined;
    const groups = (): ReadonlyMap<number, Group> => (made ??= groupsOf(mesh, byFace, cornerAt));
    const own: [number, SlantedFace][] = [];
    for (const [i, face] of body.faces.entries()) {
      if (!face.plane || !byFace.has(i)) continue;
      const towards = place ? xyzOf(quatRotate(place.turn, tupleOf(face.plane.normal))) : face.plane.normal;
      const turned = towards.x * basis.towards.x + towards.y * basis.towards.y + towards.z * basis.towards.z;
      if (turned < -EDGE_ON || sideShowing(towards)) continue;
      const found: SlantedFace = {
        view: view.id, at: refOf(entry), face: face.refName ?? face.name, towards, edgeOn: turned <= EDGE_ON,
        get triangles() {
          return groups().get(i)!.triangles;
        },
      };
      faces.push(found);
      own.push([i, found]);
    }
    bodies.push({ low, high, front, groups, faces: own });
  }
  return { faces, bodies };
}

/** How near a place is to the line between two corners, and how deep that line lies there. */
function besideEdge(p: ViewPoint, a: Corner, b: Corner): { away: number; w: number } {
  const du = b.u - a.u, dv = b.v - a.v, long = du * du + dv * dv;
  const t = long === 0 ? 0 : Math.min(1, Math.max(0, ((p.u - a.u) * du + (p.v - a.v) * dv) / long));
  return { away: Math.hypot(p.u - a.u - t * du, p.v - a.v - t * dv), w: a.w + t * (b.w - a.w) };
}

/** How deep a triangle lies at a place; null when it does not cover it. */
function depthAt(p: ViewPoint, [a, b, c]: Triangle): number | null {
  const det = (b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v);
  if (Math.abs(det) < 1e-9) return null;
  const s = ((p.u - a.u) * (c.v - a.v) - (c.u - a.u) * (p.v - a.v)) / det, r = ((b.u - a.u) * (p.v - a.v) - (p.u - a.u) * (b.v - a.v)) / det;
  return s < 0 || r < 0 || s + r > 1 ? null : a.w + s * (b.w - a.w) + r * (c.w - a.w);
}

const beyond = (p: ViewPoint, minU: number, minV: number, maxU: number, maxV: number, near: number): boolean => p.u < minU - near || p.v < minV - near || p.u > maxU + near || p.v > maxV + near;

/** Whether something of the view stands in front of a place at this depth. */
function hiddenAt({ bodies }: SlantedView, p: ViewPoint, w: number): boolean {
  const limit = w + IN_FRONT;
  for (const { low, high, front, groups } of bodies) {
    if (front <= limit || beyond(p, low.u, low.v, high.u, high.v, 0)) continue;
    for (const group of groups().values()) {
      if (group.maxW <= limit || beyond(p, group.minU, group.minV, group.maxU, group.maxV, 0)) continue;
      for (const t of group.triangles) if ((depthAt(p, t) ?? -Infinity) > limit) return true;
    }
  }
  return false;
}

/** How near a place is to a face and how deep the face lies there; null when it is not on it, or farther than `near` from the line it is. */
function reachOf({ edgeOn, triangles }: SlantedFace, p: ViewPoint, near: number): { away: number; w: number } | null {
  let away = Infinity, w = -Infinity;
  for (const t of triangles) {
    if (edgeOn) {
      for (const i of [0, 1, 2] as const) {
        const at = besideEdge(p, t[i], t[((i + 1) % 3) as 0 | 1 | 2]);
        if (at.away <= near) [away, w] = [Math.min(away, at.away), Math.max(w, at.w)];
      }
    } else {
      const at = depthAt(p, t);
      if (at !== null) [away, w] = [0, Math.max(w, at)];
    }
  }
  return away === Infinity ? null : { away, w };
}

/** The face under a place, or null. A line within `near` wins over an area, and what stands in front hides both. */
export function slantedUnder(of: SlantedView, p: ViewPoint, near: number): SlantedFace | null {
  let best: { face: SlantedFace; rank: number } | null = null;
  for (const { low, high, faces, groups } of of.bodies) {
    if (faces.length === 0 || beyond(p, low.u, low.v, high.u, high.v, near)) continue;
    for (const [i, face] of faces) {
      const { minU, minV, maxU, maxV } = groups().get(i)!;
      if (beyond(p, minU, minV, maxU, maxV, near)) continue;
      const found = reachOf(face, p, near);
      if (!found) continue;
      const rank = face.edgeOn ? found.away : near + 1;
      if ((!best || rank < best.rank) && !hiddenAt(of, p, found.w)) best = { face, rank };
    }
  }
  return best?.face ?? null;
}

/** A place on a face where a click takes it, or null: covered everywhere it was tried. The middles of its largest triangles are tried first. */
export function spotOn(of: SlantedView, face: SlantedFace): ViewPoint | null {
  const size = ([a, b, c]: Triangle): number => (face.edgeOn ? Math.max(Math.hypot(b.u - a.u, b.v - a.v), Math.hypot(c.u - b.u, c.v - b.v)) : Math.abs((b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v)));
  for (const [a, b, c] of [...face.triangles].sort((p, q) => size(q) - size(p)).slice(0, 6)) {
    const spot = { u: (a.u + b.u + c.u) / 3, v: (a.v + b.v + c.v) / 3 }, near = 1e-6 + (face.edgeOn ? 1e-3 : 0);
    // Most places that fail do so because the face itself is covered there: that is said without asking the other faces.
    const own = reachOf(face, spot, near);
    if (own && !hiddenAt(of, spot, own.w) && slantedUnder(of, spot, near) === face) return spot;
  }
  return null;
}

/** A face the keyboard may stop at, and the view it is looked for in. */
export interface SlantedStop {
  readonly of: SlantedView;
  readonly face: SlantedFace;
}

/** A stop with its place, or where the search goes on; null: none of the stops has a place. */
export type SoughtSpot = { readonly found: number; readonly spot: ViewPoint } | { readonly next: number; readonly left: number } | null;

/** Places already worked out: a view that is looked at anew has new faces. */
const spots = new WeakMap<SlantedFace, ViewPoint | null>();

/**
 * The first stop with a place from `from` on, going round in the direction `by`; `left`: how many stops are still to be looked at. It gives up for now when `enough`
 * says so, but not before it has looked at one.
 */
export function seekSpot(stops: readonly SlantedStop[], from: number, by: 1 | -1, left: number, enough: () => boolean): SoughtSpot {
  for (let index = from, rest = left; rest > 0; ) {
    const { of, face } = stops[index]!;
    let spot = spots.get(face);
    if (spot === undefined) spots.set(face, (spot = spotOn(of, face)));
    if (spot) return { found: index, spot };
    index = (index + by + stops.length) % stops.length;
    rest -= 1;
    if (rest > 0 && enough()) return { next: index, left: rest };
  }
  return null;
}
