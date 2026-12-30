// What a reference of a dimension looks like from one view: its exact 3D shape as a point, a line, a circle or a level of the flat picture, and what can be measured
// between two of them. View coordinates are mm of the model, u to the right and v up; w grows towards the eye. Pure functions.
import type { PlainViewKind } from "../document/drawings.ts";
import type { DrawingAnchor, DrawingDimension, DrawingDimensionPlace, DrawingView, Vec3 } from "../document/types.ts";
import type { DrawingFactsResult, DrawingShape } from "../engine/generated/protocol.ts";
import { crossingOf, degreesOf, type AngleLines, type LineInView } from "./angle.ts";
import { VIEW_DIRECTIONS } from "./requests.ts";

/** Below this two coordinates are the same, in mm of the model. */
const SAME = 1e-6;

export type Axis = "x" | "y" | "z";
export type ViewKind = PlainViewKind;
export type ViewDirection = "u" | "v" | "w";

export interface ViewPoint {
  readonly u: number;
  readonly v: number;
}

export interface ViewBasis {
  readonly right: Vec3;
  readonly up: Vec3;
  readonly towards: Vec3;
}

const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};

const bases = new Map<ViewKind, ViewBasis>();

export function basisOf(kind: ViewKind): ViewBasis {
  let basis = bases.get(kind);
  if (!basis) {
    const towards = unit(VIEW_DIRECTIONS[kind].towards);
    const right = unit(cross(VIEW_DIRECTIONS[kind].up, towards));
    basis = { right, up: cross(towards, right), towards };
    bases.set(kind, basis);
  }
  return basis;
}

/** A view as it is measured in: one of the kinds whose direction is fixed, or the directions themselves, such as those of a section (view-basis.ts). */
export type MeasuredView = ViewKind | ViewBasis;

const basisIn = (view: MeasuredView): ViewBasis => (typeof view === "string" ? basisOf(view) : view);

export const toView = (basis: ViewBasis, p: Vec3): ViewPoint & { w: number } => ({ u: dot(p, basis.right), v: dot(p, basis.up), w: dot(p, basis.towards) });

const AXIS: Readonly<Record<Axis, Vec3>> = { x: { x: 1, y: 0, z: 0 }, y: { x: 0, y: 1, z: 0 }, z: { x: 0, y: 0, z: 1 } };

/** Which direction of the view a direction of the model is, and which way; null when it is none of them. */
function directionOf(basis: ViewBasis, direction: Vec3): { dir: ViewDirection; sign: number } | null {
  const parts = [["u", dot(direction, basis.right)], ["v", dot(direction, basis.up)], ["w", dot(direction, basis.towards)]] as const;
  for (const [dir, part] of parts) if (Math.abs(Math.abs(part) - 1) < 1e-6) return { dir, sign: Math.sign(part) };
  return null;
}

export const axisInView = (basis: ViewBasis, axis: Axis): { dir: ViewDirection; sign: number } | null => directionOf(basis, AXIS[axis]);

export type ViewGeom =
  | { readonly kind: "point"; readonly u: number; readonly v: number; readonly w: number }
  | { readonly kind: "segment"; readonly a: ViewPoint; readonly b: ViewPoint; readonly w: number | null }
  /** A plane or an end of the body: every place with this coordinate. */
  | { readonly kind: "level"; readonly dir: ViewDirection; readonly at: number }
  /** A circle or arc; `flat`: seen as a circle, not as a line. `middle`: of an arc, the point half way. */
  | { readonly kind: "circle"; readonly u: number; readonly v: number; readonly w: number; readonly r: number; readonly flat: boolean; readonly middle?: ViewPoint }
  /** A round face seen from the side: its axis in the picture. */
  | { readonly kind: "cylinder"; readonly u: number; readonly v: number; readonly along: ViewPoint; readonly r: number };

/** The point half way along an arc that runs counter-clockwise about its axis from start to end. */
function arcMiddle(center: Vec3, axis: Vec3, start: Vec3, end: Vec3): Vec3 {
  const a = { x: start.x - center.x, y: start.y - center.y, z: start.z - center.z };
  const b = { x: end.x - center.x, y: end.y - center.y, z: end.z - center.z };
  const n = unit(axis);
  let sweep = Math.atan2(dot(n, cross(a, b)), dot(a, b));
  if (sweep <= 0) sweep += 2 * Math.PI;
  const c = Math.cos(sweep / 2), s = Math.sin(sweep / 2), side = cross(n, a);
  return { x: center.x + a.x * c + side.x * s, y: center.y + a.y * c + side.y * s, z: center.z + a.z * c + side.z * s };
}

export function geomOf(basis: ViewBasis, shape: DrawingShape, anchor: DrawingAnchor): ViewGeom | null {
  switch (shape.kind) {
    case "point":
      return { kind: "point", ...toView(basis, shape.at) };
    case "line": {
      const a = toView(basis, shape.start), b = toView(basis, shape.end);
      if (Math.hypot(b.u - a.u, b.v - a.v) < SAME) return { kind: "point", u: a.u, v: a.v, w: (a.w + b.w) / 2 };
      return { kind: "segment", a: { u: a.u, v: a.v }, b: { u: b.u, v: b.v }, w: Math.abs(a.w - b.w) < SAME ? a.w : null };
    }
    case "circle": {
      const c = toView(basis, shape.center);
      const flat = Math.abs(Math.abs(dot(unit(shape.axis), basis.towards)) - 1) < 1e-6;
      const middle = flat && shape.start && shape.end ? toView(basis, arcMiddle(shape.center, shape.axis, shape.start, shape.end)) : undefined;
      return { kind: "circle", u: c.u, v: c.v, w: c.w, r: shape.radius, flat, ...(middle ? { middle: { u: middle.u, v: middle.v } } : {}) };
    }
    case "cylinder": {
      const c = toView(basis, shape.at);
      const axis = unit(shape.axis);
      if (Math.abs(Math.abs(dot(axis, basis.towards)) - 1) < 1e-6) return { kind: "circle", u: c.u, v: c.v, w: c.w, r: shape.radius, flat: true };
      const along = toView(basis, axis);
      const length = Math.hypot(along.u, along.v);
      if (length < SAME) return null;
      return { kind: "cylinder", u: c.u, v: c.v, along: { u: along.u / length, v: along.v / length }, r: shape.radius };
    }
    case "plane": {
      const normal = directionOf(basis, unit(shape.normal));
      return normal ? { kind: "level", dir: normal.dir, at: toView(basis, shape.at)[normal.dir] } : null;
    }
    case "range": {
      if (anchor.kind !== "extent") return null;
      const axis = axisInView(basis, anchor.axis);
      return axis ? { kind: "level", dir: axis.dir, at: axis.sign * (anchor.end === "low" ? shape.low : shape.high) } : null;
    }
    case "other":
      return null;
  }
}

const sideOf = (anchor: DrawingAnchor): number => (anchor.kind === "face" && anchor.side ? (anchor.side === "low" ? -1 : 1) : 0);

/** Where a thing is in one direction of the picture; null when it has no single coordinate there. */
function coordinate(g: ViewGeom, dir: "u" | "v", side: number): number | null {
  switch (g.kind) {
    case "point":
    case "circle":
      return g[dir];
    case "segment":
      return Math.abs(g.a[dir] - g.b[dir]) < SAME ? g.a[dir] : null;
    case "level":
      return g.dir === dir ? g.at : null;
    case "cylinder":
      // Its axis runs across the measured direction.
      return Math.abs(g.along[dir]) < 1e-6 ? g[dir] + side * g.r : null;
  }
}

function depth(g: ViewGeom): number | null {
  switch (g.kind) {
    case "point":
      return g.w;
    case "segment":
      return g.w;
    case "level":
      return g.dir === "w" ? g.at : null;
    case "circle":
      return g.flat ? g.w : null;
    case "cylinder":
      return null;
  }
}

/** Where an end of a linear dimension lies; `from` and `to`: how far the feature reaches across the measured direction, absent for a level that has no place there. */
export interface DimensionEnd {
  readonly u: number;
  readonly v: number;
  readonly span?: readonly [number, number];
}

export type MeasuredGeometry =
  | { readonly kind: "linear"; readonly direction: ViewPoint; readonly a: DimensionEnd; readonly b: DimensionEnd }
  /** A radius or diameter: the centre in the picture and, seen from the side, the direction of the axis. */
  | {
      readonly kind: "round";
      readonly u: number;
      readonly v: number;
      readonly r: number;
      readonly middle?: ViewPoint;
      readonly along?: ViewPoint;
      /** What is drawn of its outline, as straight pieces, where the view is cut open: the arrow ends on it. Absent: all of it counts. */
      readonly drawn?: readonly (readonly ViewPoint[])[];
    }
  /** An angle: the two lines from where they cross, and which of the four fields is measured. */
  | ({ readonly kind: "angle"; readonly sector: number } & AngleLines)
  /** A place that is pointed at. `other`: the same thing is seen there too, and the leader takes the one on the side of its text. */
  | { readonly kind: "spot"; readonly u: number; readonly v: number; readonly other?: ViewPoint };

export interface Measured {
  readonly value: number;
  readonly geometry: MeasuredGeometry;
}

function end(g: ViewGeom, direction: "u" | "v", at: number): DimensionEnd {
  const other = direction === "u" ? "v" : "u";
  const make = (across: number, span?: readonly [number, number]): DimensionEnd => ({
    ...(direction === "u" ? { u: at, v: across } : { u: across, v: at }),
    ...(span ? { span } : {}),
  });
  switch (g.kind) {
    case "point":
    case "circle":
      return make(g[other], [g[other], g[other]]);
    case "segment": {
      const low = Math.min(g.a[other], g.b[other]), high = Math.max(g.a[other], g.b[other]);
      return make((low + high) / 2, [low, high]);
    }
    case "level":
    case "cylinder":
      return make(0);
  }
}

function along(direction: "u" | "v", ga: ViewGeom, gb: ViewGeom, sideA: number, sideB: number): Measured | null {
  const a = coordinate(ga, direction, sideA), b = coordinate(gb, direction, sideB);
  if (a === null || b === null) return null;
  return { value: Math.abs(b - a), geometry: { kind: "linear", direction: direction === "u" ? { u: 1, v: 0 } : { u: 0, v: 1 }, a: end(ga, direction, a), b: end(gb, direction, b) } };
}

const pointOf = (g: ViewGeom): ViewPoint | null => (g.kind === "point" || g.kind === "circle" ? { u: g.u, v: g.v } : null);

/** The shortest distance in the picture: along u or v where that is what it is, else slanted. */
function shortest(ga: ViewGeom, gb: ViewGeom, sideA: number, sideB: number): Measured | null {
  const points = [pointOf(ga), pointOf(gb)] as const;
  const [pa, pb] = points;
  if (pa && pb) {
    if (Math.abs(pa.v - pb.v) < SAME) return along("u", ga, gb, sideA, sideB);
    if (Math.abs(pa.u - pb.u) < SAME) return along("v", ga, gb, sideA, sideB);
    return aligned(pa, pb);
  }
  const straight = (g: ViewGeom): boolean => g.kind === "level" || g.kind === "cylinder" || (g.kind === "segment" && (Math.abs(g.a.u - g.b.u) < SAME || Math.abs(g.a.v - g.b.v) < SAME));
  if (straight(ga) || straight(gb)) return along("u", ga, gb, sideA, sideB) ?? along("v", ga, gb, sideA, sideB);
  // A slanted straight edge against a point or a parallel edge.
  const line = ga.kind === "segment" ? ga : gb.kind === "segment" ? gb : null;
  if (!line) return null;
  const other = line === ga ? gb : ga;
  const d = { u: line.b.u - line.a.u, v: line.b.v - line.a.v };
  let p = pointOf(other);
  if (!p && other.kind === "segment" && Math.abs(d.u * (other.b.v - other.a.v) - d.v * (other.b.u - other.a.u)) < SAME * Math.hypot(d.u, d.v)) p = other.a;
  if (!p) return null;
  const t = ((p.u - line.a.u) * d.u + (p.v - line.a.v) * d.v) / (d.u * d.u + d.v * d.v);
  const foot = { u: line.a.u + t * d.u, v: line.a.v + t * d.v };
  return line === ga ? aligned(foot, p) : aligned(p, foot);
}

function aligned(a: ViewPoint, b: ViewPoint): Measured {
  const value = Math.hypot(b.u - a.u, b.v - a.v);
  const direction = value < SAME ? { u: 1, v: 0 } : { u: (b.u - a.u) / value, v: (b.v - a.v) / value };
  return { value, geometry: { kind: "linear", direction, a: { ...a }, b: { ...b } } };
}

/**
 * Whether a view of this kind may carry dimensions: a pictorial view shows lengths foreshortened, so nothing is measured there. A detail is as the view it is taken
 * from (view-basis.ts, takesDimensions).
 */
export const carriesDimensions = (view: { readonly kind: DrawingView["kind"] }): boolean => view.kind !== "pictorial";

/**
 * Why an angle is refused. notStraight: neither a straight edge nor a flat face. notInSheet: it leans out of the sheet or is not seen as a line, so the number would be
 * wrong. parallel: the two run the same way.
 */
export type AngleRefusal = "notStraight" | "notInSheet" | "parallel";

/** A direction leans out of the sheet, or a face is not seen edge-on, from this part of it on. */
const LEANS = 1e-6;

function lineInView(basis: ViewBasis, shape: DrawingShape): LineInView | AngleRefusal {
  if (shape.kind === "line") {
    const along = unit({ x: shape.end.x - shape.start.x, y: shape.end.y - shape.start.y, z: shape.end.z - shape.start.z });
    if (Math.abs(dot(along, basis.towards)) > LEANS) return "notInSheet";
    const a = toView(basis, shape.start), b = toView(basis, shape.end);
    if (Math.hypot(b.u - a.u, b.v - a.v) < SAME) return "notStraight";
    return { through: a, along: { u: b.u - a.u, v: b.v - a.v }, ends: [a, b] };
  }
  if (shape.kind === "plane") {
    const normal = unit(shape.normal);
    if (Math.abs(dot(normal, basis.towards)) > LEANS) return "notInSheet";
    return { through: toView(basis, shape.at), along: { u: -dot(normal, basis.up), v: dot(normal, basis.right) } };
  }
  return "notStraight";
}

/** The angle of one of the four fields between two straight edges or flat faces as a view shows them, or why there is none. */
export function measureAngle(view: MeasuredView, a: DrawingShape, b: DrawingShape, sector = 0): Measured | AngleRefusal {
  const basis = basisIn(view);
  const first = lineInView(basis, a), second = lineInView(basis, b);
  if (typeof first === "string") return first;
  if (typeof second === "string") return second;
  const lines = crossingOf(first, second);
  if (!lines) return "parallel";
  return { value: degreesOf(lines, sector), geometry: { kind: "angle", sector, ...lines } };
}

/**
 * What a dimension measures between its shapes (b only for a distance, a thickness and an angle); null when these shapes have no such size, or the view takes none.
 * `place` says which of the four fields of an angle is meant; without it the first.
 */
export function measureDimension(
  d: Pick<DrawingDimension, "kind" | "axis" | "a" | "b"> & { readonly place?: DrawingDimensionPlace },
  view: MeasuredView,
  a: DrawingShape,
  b: DrawingShape | undefined,
): Measured | null {
  if (view === "pictorial") return null;
  if (d.kind === "angle") {
    const angle = d.b && b ? measureAngle(view, a, b, d.place?.kind === "arc" ? d.place.sector : 0) : "notStraight";
    return typeof angle === "string" ? null : angle;
  }
  const basis = basisIn(view);
  const ga = geomOf(basis, a, d.a);
  if (!ga) return null;
  if (d.kind === "diameter" || d.kind === "radius") {
    if (ga.kind !== "circle" && ga.kind !== "cylinder") return null;
    return {
      value: d.kind === "radius" ? ga.r : 2 * ga.r,
      geometry: {
        kind: "round",
        u: ga.u,
        v: ga.v,
        r: ga.r,
        ...(ga.kind === "circle" && ga.middle ? { middle: ga.middle } : {}),
        ...(ga.kind === "cylinder" ? { along: ga.along } : {}),
      },
    };
  }
  const gb = d.b && b ? geomOf(basis, b, d.b) : null;
  if (!gb || !d.b) return null;
  if (d.kind === "thickness") {
    const wa = depth(ga), wb = depth(gb);
    if (wa === null || wb === null) return null;
    // The point of a plane may lie beside its face: whoever knows the faces names a better place (AnchorAnswers.spot).
    const spot = pointOf(ga) ?? pointOf(gb) ?? (ga.kind === "segment" ? ga.a : a.kind === "plane" ? toView(basis, a.at) : { u: 0, v: 0 });
    return { value: Math.abs(wb - wa), geometry: { kind: "spot", u: spot.u, v: spot.v } };
  }
  const sideA = sideOf(d.a), sideB = sideOf(d.b);
  if (d.axis) return along(d.axis === "horizontal" ? "u" : "v", ga, gb, sideA, sideB);
  return shortest(ga, gb, sideA, sideB);
}

// ------------------------------------------------------------------------------------------------ the thickness behind a face

/** notFlat: the view does not show the face flat. noOpposite: no flat face runs the same way behind it. unclear: it cannot be told for sure what lies behind the place. */
export type ThicknessRefusal = "notFlat" | "noOpposite" | "unclear";

/** What of drawing.facts tells what lies behind a face. `floor`: the flat face at the bottom of a blind opening, where the engine names it. */
export type ThicknessFacts = Pick<DrawingFactsResult, "levels" | "rounds" | "corners" | "unexplained" | "min" | "max" | "complete"> & {
  readonly openings: readonly (DrawingFactsResult["openings"][number] & { readonly floor?: string })[];
};

type Opening = ThicknessFacts["openings"][number];
type Level = DrawingFactsResult["levels"][number];

/** Two places along an axis this near are the same level, in mm. */
const SAME_LEVEL = 1e-4;

/** The flat faces of the body that lie behind one that is seen flat, going into the material, the nearest first. */
function levelsBehind(view: MeasuredView, shape: DrawingShape, facts: Pick<DrawingFactsResult, "levels">) {
  if (shape.kind !== "plane") return null;
  const basis = basisIn(view);
  const normal = unit(shape.normal);
  const axis = (["x", "y", "z"] as const).find((a) => Math.abs(Math.abs(normal[a]) - 1) < 1e-6);
  if (!axis || directionOf(basis, normal)?.dir !== "w") return null;
  const side = Math.sign(normal[axis]);
  /** How far behind the face a coordinate along the axis lies. */
  const behind = (at: number): number => (shape.at[axis] - at) * side;
  const levels = facts.levels.filter((l) => l.axis === axis && behind(l.at) > SAME).sort((p, q) => behind(p.at) - behind(q.at));
  return { basis, normal, axis, side, behind, levels };
}

/** The faces whose shapes drawing.anchors has to tell before thicknessPartner can name the other side; empty where the view does not show the face flat. */
export function thicknessFaces(view: MeasuredView, shape: DrawingShape, facts: Pick<DrawingFactsResult, "levels" | "unexplained">): string[] {
  const found = levelsBehind(view, shape, facts);
  return found ? [...found.levels.flatMap((l) => l.faces), ...facts.unexplained.flatMap((u) => (u.surface === "plane" ? u.faces : []))] : [];
}

/**
 * Whether the straight edges of the faces on one level go around a place of the view (even-odd, so a cut-out in a face is outside). Null when they close no outline,
 * because there are none or a part of the border is slanted or round. The borders of openings are left out: what is cut there is looked at on its own.
 */
function goesAround(basis: ViewBasis, edges: Level["edges"], openings: ReadonlySet<string>, at: ViewPoint): boolean | null {
  const ends = new Map<string, number>();
  let inside = false;
  for (const { edge, shape } of edges) {
    if (shape.kind !== "line" || openings.has(edge)) continue;
    const a = toView(basis, shape.start), b = toView(basis, shape.end);
    for (const p of [a, b]) {
      const key = `${p.u.toFixed(4)} ${p.v.toFixed(4)}`;
      ends.set(key, (ends.get(key) ?? 0) + 1);
    }
    if (a.v > at.v !== b.v > at.v && at.u < a.u + ((at.v - a.v) / (b.v - a.v)) * (b.u - a.u)) inside = !inside;
  }
  return !ends.size || [...ends.values()].some((n) => n % 2) ? null : inside;
}

/** Whether the outline of an opening holds a place of the view; null where its form does not tell. */
function holds(basis: ViewBasis, opening: Pick<Opening, "form" | "min" | "max" | "radius">, at: ViewPoint): boolean | null {
  const a = toView(basis, opening.min), b = toView(basis, opening.max);
  const lowU = Math.min(a.u, b.u), highU = Math.max(a.u, b.u), lowV = Math.min(a.v, b.v), highV = Math.max(a.v, b.v);
  if (at.u < lowU - SAME || at.u > highU + SAME || at.v < lowV - SAME || at.v > highV + SAME) return false;
  if (opening.form === "other") return null;
  // A circle, a slot and a rectangle with round corners are the places within their radius of an inner rectangle.
  const r = opening.radius ?? 0;
  const past = (x: number, low: number, high: number): number => Math.max(low + r - x, 0, x - (high - r));
  return Math.hypot(past(at.u, lowU, highU), past(at.v, lowV, highV)) <= r + SAME;
}

/**
 * The face a thickness goes to from a face the view shows flat: the one that runs the same way, looks the other way and lies right behind the clicked place `at` (view
 * coordinates). The clicked face itself is never replaced. A number that is not sure is not given: where a hole, a cut-out, a step or a sloped face from the other side
 * leaves it open which face that is, the answer is "unclear".
 */
export function thicknessPartner(
  view: MeasuredView,
  shape: DrawingShape,
  facts: ThicknessFacts,
  shapeOf: (face: string) => DrawingShape | undefined,
  at: ViewPoint,
): { readonly face: string; readonly value: number } | ThicknessRefusal {
  const behindFace = levelsBehind(view, shape, facts);
  if (!behindFace || shape.kind !== "plane") return "notFlat";
  const { basis, normal, axis, side, behind, levels } = behindFace;
  // With something left out of the facts, nothing can be ruled out.
  if (!facts.complete) return "unclear";

  const opposite = levels.flatMap((level) => {
    const faces = level.faces.filter((face) => {
      const other = shapeOf(face);
      return other?.kind === "plane" && dot(unit(other.normal), normal) < -1 + 1e-6;
    });
    return faces.length ? [{ level, faces, depth: behind(level.at) }] : [];
  });
  if (!opposite.length) return "noOpposite";
  const to = (face: string | undefined) => {
    const other = face === undefined ? undefined : shapeOf(face);
    return face !== undefined && other?.kind === "plane" ? { face, value: Math.abs(other.at[axis] - shape.at[axis]) } : "unclear";
  };
  const floorAt = (depth: number) => opposite.find((o) => Math.abs(o.depth - depth) < SAME_LEVEL);

  // Holes along the line of sight. Their walls say how far they reach, also inside a counterbore.
  const round = (c: { readonly center: Vec3; readonly radius: number }): boolean => {
    const centre = toView(basis, c.center);
    return Math.hypot(at.u - centre.u, at.v - centre.v) <= c.radius + SAME;
  };
  const cylinders = facts.rounds.filter((r) => r.axis === axis && round(r)).flatMap((r) => {
    const ends = [behind(r.center[axis]), behind(r.center[axis] + r.length)];
    return Math.max(...ends) > SAME ? [{ inside: r.inside, near: Math.min(...ends) }] : [];
  });
  const holes = cylinders.filter((c) => c.inside);
  if (holes.length) {
    const near = Math.min(...holes.map((h) => h.near));
    // A pin in the hole, or a hole that reaches the clicked face.
    if (cylinders.length > holes.length || near <= SAME) return "unclear";
    const floor = floorAt(near);
    // The floor the engine names for the opening of this hole, else the only face on its level.
    const named = facts.openings.find((o) => o.floor !== undefined && o.axis === axis && holds(basis, o, at) === true && floor?.faces.includes(o.floor));
    return to(named?.floor ?? (floor?.faces.length === 1 ? floor.faces[0] : undefined));
  }
  if (facts.corners.some((c) => c.axis === axis && c.inside && round(c))) return "unclear";

  // Cut-outs from the other side.
  const borders = new Set(facts.openings.flatMap((o) => o.edges.map((e) => e.edge)));
  const back = facts.openings.filter((o) => o.axis === axis && o.looks === (side > 0 ? "low" : "high") && behind(o.min[axis]) > SAME);
  const floorDepth = (o: Opening): number | undefined => (o.depth === undefined ? undefined : behind(o.min[axis]) - o.depth);
  // The depth of an opening is that behind its middle: something else there makes it the depth of that.
  const isCovered = (cut: Opening): boolean => {
    const middle = toView(basis, { x: (cut.min.x + cut.max.x) / 2, y: (cut.min.y + cut.max.y) / 2, z: (cut.min.z + cut.max.z) / 2 });
    return back.some((o) => o !== cut && holds(basis, o, middle) !== false);
  };
  const here = back.filter((o) => holds(basis, o, at) !== false);
  if (here.length) {
    const [cut] = here;
    const depth = floorDepth(cut!);
    if (here.length > 1 || depth === undefined || holds(basis, cut!, at) === null || cut!.form === "circle") return "unclear";
    const floor = floorAt(depth);
    if (isCovered(cut!) || !floor || goesAround(basis, floor.level.edges, borders, at) === false) return "unclear";
    return to(cut!.floor ?? (floor.faces.length === 1 ? floor.faces[0] : undefined));
  }

  // No hole and no cut-out here: the outline of the faces on each level behind says whether the place lies on them.
  const sloped =
    facts.corners.some((c) => c.inside && c.axis !== axis) ||
    facts.unexplained.some(
      (u) =>
        u.surface !== "plane" ||
        u.faces.some((face) => {
          const other = shapeOf(face);
          return other?.kind !== "plane" || dot(unit(other.normal), normal) < -1e-6;
        }),
    );
  const end = side > 0 ? facts.min[axis] : facts.max[axis];
  // How many faces of a level are floors of holes and cut-outs from behind. All of them were looked at above, so none of those is at this place.
  const floorsAt = (depth: number): number => {
    const drilled = facts.rounds.filter((r) => r.axis === axis && r.inside && Math.abs(Math.min(behind(r.center[axis]), behind(r.center[axis] + r.length)) - depth) < SAME_LEVEL);
    const pockets = back.filter((o) => o.form !== "circle" && !isCovered(o) && Math.abs((floorDepth(o) ?? -1) - depth) < SAME_LEVEL);
    return drilled.length + pockets.length;
  };
  for (const [i, { level, faces, depth }] of opposite.entries()) {
    if (faces.length <= floorsAt(depth)) continue;
    const around = goesAround(basis, level.edges, borders, at);
    if (around === false) continue;
    // An outline that cannot be told is trusted only for the last face behind, and only while nothing sloped could lie before it.
    if (around === null && (i < opposite.length - 1 || sloped)) return "unclear";
    // Several faces on the far end of the body are one outer side; further in it cannot be told which of them it is.
    return faces.length === 1 || Math.abs(level.at - end) < SAME_LEVEL ? to(faces[0]) : "unclear";
  }
  return "unclear";
}
