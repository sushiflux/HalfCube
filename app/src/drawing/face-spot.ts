// Where on a face the line of a dimension ends, for the two kinds whose exact shape does not say it: the point of a plane or of an axis may lie anywhere on it, far from
// the part. Of a thickness: at a place where the face and the one behind it really lie behind each other, that is seen from the front and lies in
// the shown piece of the view. The number is true there and nowhere else for sure: beside a pocket the same face can belong to another thickness. It is read from the
// triangles of the display, which only choose the place; the number itself comes from the exact faces. Pure functions.
import { applyPlacement, type Placement } from "../assembly/placement.ts";
import type { DrawingCylinderShape, DrawingPlaneShape } from "../engine/generated/protocol.ts";
import type { BodyView } from "../model/editors.ts";
import type { ShownEntry } from "./shown.ts";
import { toView, type ViewBasis, type ViewPoint } from "./viewspace.ts";

/** A corner in the view; `w` grows towards the eye. */
type Corner = ViewPoint & { readonly w: number };
type Triangle = readonly [Corner, Corner, Corner];

export interface ThicknessFace {
  /** The name the dimension keeps. */
  readonly name: string;
  /** What the engine found under it: the face itself when its name reads differently now. */
  readonly shape: DrawingPlaneShape;
}

export interface ThicknessPlace {
  readonly basis: ViewBasis;
  readonly shown: readonly ShownEntry[];
  readonly bodies: readonly Pick<BodyView, "id" | "faces" | "mesh">[];
  /** The body both faces belong to, by its place in `shown`. */
  readonly entry: number;
  readonly a: ThicknessFace;
  readonly b: ThicknessFace;
  /** The places in `shown` of what may lie in front. Empty where that cannot be told, as in a section: what was cut away hides nothing. */
  readonly hiding: readonly number[];
  /** Whether the view shows this place: a detail shows its circle, a shortened view leaves a piece out. */
  readonly inPicture: (at: ViewPoint) => boolean;
}

/** So many places along each side of the piece are tried, the middle first. Odd, so that one lies in the middle. */
const ROWS = 15;
/** Nothing nearer than this in front of a face hides it, in mm: the triangles of the face itself lie there. */
const IN_FRONT = 1e-2;
const SAME_PLANE = 1e-3;

const placementOf = ({ place }: ShownEntry): Placement | null =>
  place ? { move: [place.move.x, place.move.y, place.move.z], turn: [place.turn.x, place.turn.y, place.turn.z, place.turn.w] } : null;

function* triangles(basis: ViewBasis, entry: ShownEntry, body: Pick<BodyView, "mesh">, of?: ReadonlySet<number>): Generator<Triangle> {
  const { positions, indices, triangleFace } = body.mesh;
  const placement = placementOf(entry);
  const corner = (i: number): Corner => {
    const v = indices[i]! * 3;
    const [x, y, z] = placement ? applyPlacement(placement, [positions[v]!, positions[v + 1]!, positions[v + 2]!]) : [positions[v]!, positions[v + 1]!, positions[v + 2]!];
    return toView(basis, { x, y, z });
  };
  for (let t = 0; t < triangleFace.length; t++) if (!of || of.has(triangleFace[t]!)) yield [corner(3 * t), corner(3 * t + 1), corner(3 * t + 2)];
}

/** How near a triangle is to the eye at a place of the view; null where it does not reach, or is seen edge-on. */
function depthAt([a, b, c]: Triangle, at: ViewPoint): number | null {
  const det = (b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v);
  if (Math.abs(det) < 1e-9) return null;
  const s = ((at.u - a.u) * (c.v - a.v) - (c.u - a.u) * (at.v - a.v)) / det;
  const r = ((b.u - a.u) * (at.v - a.v) - (at.u - a.u) * (b.v - a.v)) / det;
  return s < 0 || r < 0 || s + r > 1 ? null : a.w + s * (b.w - a.w) + r * (c.w - a.w);
}

const covers = (list: readonly Triangle[], at: ViewPoint): boolean => list.some((t) => depthAt(t, at) !== null);

/** The faces of the display a name stands for: that one, else the flat ones in the plane the engine found. */
function facesOf(body: Pick<BodyView, "faces">, { name, shape }: ThicknessFace, inBody: (p: DrawingPlaneShape["at"]) => DrawingPlaneShape["at"]): ReadonlySet<number> {
  const named = body.faces.findIndex((f) => f.name === name || f.refName === name);
  if (named >= 0) return new Set([named]);
  const at = inBody(shape.at);
  return new Set(
    body.faces.flatMap(({ plane }, i) => {
      if (!plane) return [];
      const { point: p, normal: n } = plane;
      return Math.abs((at.x - p.x) * n.x + (at.y - p.y) * n.y + (at.z - p.z) * n.z) < SAME_PLANE ? [i] : [];
    }),
  );
}

interface Rect {
  readonly low: ViewPoint;
  readonly high: ViewPoint;
}

function around(list: readonly Triangle[]): Rect {
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
  for (const t of list) for (const p of t) {
    minU = Math.min(minU, p.u);
    minV = Math.min(minV, p.v);
    maxU = Math.max(maxU, p.u);
    maxV = Math.max(maxV, p.v);
  }
  return { low: { u: minU, v: minV }, high: { u: maxU, v: maxV } };
}

/** The places around one, in cells; a little less than one, so that the border of a rectangle does not decide by rounding. */
const AROUND = [[0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]] as const;

/** The middles of the cells of a grid, from the middle outwards. Counted in cells, so the order does not depend on where the part lies. */
const CELLS = Array.from({ length: ROWS * ROWS }, (_, i) => ({ u: (i % ROWS) - (ROWS - 1) / 2, v: Math.floor(i / ROWS) - (ROWS - 1) / 2 })).sort((p, q) => p.u * p.u + p.v * p.v - q.u * q.u - q.v * q.v);

/** The place, in the coordinates of the view; null when the triangles show none. What is hidden everywhere, or lies beside the shown piece, gets the best there is. */
export function thicknessSpot({ basis, shown, bodies, entry, a, b, hiding, inPicture }: ThicknessPlace): ViewPoint | null {
  const own = shown[entry];
  const body = own && bodies.find((x) => x.id === own.body);
  if (!body) return null;
  const placement = placementOf(own);
  const inBody = (p: DrawingPlaneShape["at"]): DrawingPlaneShape["at"] => {
    if (!placement) return p;
    const [x, y, z] = applyPlacement({ move: [0, 0, 0], turn: [-placement.turn[0], -placement.turn[1], -placement.turn[2], placement.turn[3]] }, [p.x - placement.move[0], p.y - placement.move[1], p.z - placement.move[2]]);
    return { x, y, z };
  };
  const [one, other] = [a, b].map((face) => [...triangles(basis, own, body, facesOf(body, face, inBody))]) as [Triangle[], Triangle[]];
  if (!one.length || !other.length) return null;

  const p = around(one), q = around(other);
  const low = { u: Math.max(p.low.u, q.low.u), v: Math.max(p.low.v, q.low.v) }, high = { u: Math.min(p.high.u, q.high.u), v: Math.min(p.high.v, q.high.v) };
  const middle = { u: (low.u + high.u) / 2, v: (low.v + high.v) / 2 }, step = { u: (high.u - low.u) / ROWS, v: (high.v - low.v) / ROWS };
  if (step.u <= 0 || step.v <= 0) return null;
  const centre = ([x, y, z]: Triangle): ViewPoint => ({ u: (x.u + y.u + z.u) / 3, v: (x.v + y.v + z.v) / 3 });
  // A narrow piece slips through the grid; the middle of a triangle lies in its face for certain.
  const tried = [...CELLS.map((c) => ({ u: middle.u + c.u * step.u, v: middle.v + c.v * step.v })), ...[...one, ...other].map(centre)];
  const inBoth = (at: ViewPoint): boolean => covers(one, at) && covers(other, at);
  const both = tried.filter(inBoth);
  if (!both.length) return null;
  // First the places with material all around: on an edge it would be open which face is meant.
  const amid = both.filter((at) => AROUND.every(([u, v]) => inBoth({ u: at.u + u * step.u, v: at.v + v * step.v })));

  const front = Math.max(one[0]![0].w, other[0]![0].w) + IN_FRONT;
  const before: Triangle[] = [];
  for (const i of hiding) {
    const entryBody = shown[i] && bodies.find((x) => x.id === shown[i]!.body);
    if (!entryBody) continue;
    for (const t of triangles(basis, shown[i]!, entryBody)) {
      const [x, y, z] = t;
      if (Math.max(x.w, y.w, z.w) <= front || Math.max(x.u, y.u, z.u) < low.u || Math.min(x.u, y.u, z.u) > high.u || Math.max(x.v, y.v, z.v) < low.v || Math.min(x.v, y.v, z.v) > high.v) continue;
      before.push(t);
    }
  }
  const seen = (at: ViewPoint): boolean => !before.some((t) => (depthAt(t, at) ?? -Infinity) > front);
  const places = [amid.filter(inPicture), both.filter(inPicture), both];
  for (const list of places) {
    const found = list.find(seen);
    if (found) return found;
  }
  return places.flat()[0]!;
}

/** The middle of a round face seen from the side: its place along the axis. `inPicture` as for a thickness. */
export interface AxisPlace extends Pick<ThicknessPlace, "basis" | "shown" | "bodies" | "entry" | "inPicture"> {
  readonly face: string;
  readonly shape: DrawingCylinderShape;
}

/** So many places along the axis are tried where a detail or a shortened view does not show the first ones. */
const ALONG = 15;

/**
 * Where on its axis a round face is measured, in the coordinates of the view. Null: the point the engine names lies on the face and in the picture, or the triangles do not
 * tell; then that point stays.
 */
export function axisSpot({ basis, shown, bodies, entry, inPicture, face, shape }: AxisPlace): ViewPoint | null {
  const own = shown[entry];
  const body = own && bodies.find((x) => x.id === own.body);
  const named = body ? body.faces.findIndex((f) => f.name === face || f.refName === face) : -1;
  if (!body || named < 0) return null;
  const at = toView(basis, shape.at), way = toView(basis, shape.axis), length = Math.hypot(way.u, way.v);
  if (length < 1e-6) return null;
  let low = Infinity, high = -Infinity;
  for (const t of triangles(basis, own, body, new Set([named]))) for (const p of t) {
    const along = ((p.u - at.u) * way.u + (p.v - at.v) * way.v) / length;
    low = Math.min(low, along);
    high = Math.max(high, along);
  }
  if (low > high) return null;
  const place = (along: number): ViewPoint => ({ u: at.u + (along * way.u) / length, v: at.v + (along * way.v) / length });
  const onFace = low <= SAME_PLANE && high >= -SAME_PLANE;
  if (onFace && inPicture(at)) return null;
  const middle = (low + high) / 2;
  const tried = Array.from({ length: ALONG }, (_, i) => middle + ((i - (ALONG - 1) / 2) * (high - low)) / ALONG).sort((p, q) => Math.abs(p - middle) - Math.abs(q - middle));
  return tried.map(place).find(inPicture) ?? (onFace ? null : place(middle));
}
