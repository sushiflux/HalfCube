// The maths of the exploded view: where every part and every body moves for one slider position t in [0, 1]. Pure, deterministic, no randomness, no UI.
//
// The rules (they are binding; the direction never comes from what hides or blocks what, only from centres, sizes and the axes of the joints):
// - What moves is a tree: a part holds its bodies and the parts in it. The things with the same parent form a level. A level spreads about its own centre and
//   moves as a whole with its parent, so the displacement of a thing is that of its parent plus its own. A body is never cut.
// - Without a joint a thing moves away from the centre of its level, in proportion to how far its centre is from it. In proportion, because then two bodies
//   that touch always come apart whatever their shape, and the levels fit into each other. The centre is that of the fixed parts when the level has some,
//   so everything spreads around what stays, otherwise the mean of all. Things whose centres are the same leave each other along a fixed axis (+Z).
// - With a joint a part moves along the axis of the joint, away from its partner, by a distance that grows with the size of the two, and what hangs on a part
//   goes with it. The axis of a turning joint only counts for a part that sits around it, like a bolt or a wheel; one that sits beside it, like a door,
//   moves straight away from its partner across the axis (TURN_AXIS_SHARE).
// - Without a joint something small that sits on something big, like a handle on a door, belongs to it: it goes with it and comes off it along the one axis
//   along which its centre lies outside the box of the big one (carriersOf). It has no say in the centre of the level, so the others spread as if it were
//   not there. Only boxes, sizes and centres decide what sits on what.
// - Fixed parts stay where they are, as a whole; their bodies spread like those of any other part.
// - One slider for everything: the result is linear in t, `displacement = t * (automatic + offset set by hand)`. Nothing is staged, and nothing is stored but,
//   at most, one offset per part and per body.
//
// Everything is in the coordinates of the view, of the SOLVED assembly (the placements the joints gave); explode-scene.ts reads it from the document. The plan
// (what does not depend on t) is made once, the slider only multiplies.
import { compareIds } from "./ids.ts";
import type { Frame } from "./frame.ts";
import { jointOriginOnA } from "./joint-motion.ts";
import type { JointSpec, JointType } from "./joint-types.ts";
import { applyDirection, composePlacements, IDENTITY_PLACEMENT, type Placement, type Quat, type Vec3 } from "./placement.ts";
import { add, dot, length, scale, sub } from "../viewport/math.ts";
import { quatRotate } from "../viewport/rotation.ts";

/** How far a level spreads at t = 1: the distance of a thing from the centre of its level grows by this share. */
export const EXPLODE_FACTOR = 0.6;

/** The axis along which things leave each other whose centres are the same. */
export const EXPLODE_FALLBACK_AXIS: Vec3 = [0, 0, 1];

/**
 * How near the axis of a turning joint the centre of a part has to be for the part to leave along it, as a share of how far the part reaches from its own
 * centre across the axis. A bolt, a wheel or a knob turns about its middle (0), a door, a lid or a lever is held at its edge (1); half way between the two is
 * the border, so the axis has to run through the middle half of the part.
 */
export const TURN_AXIS_SHARE = 0.5;

/** Something small has at most this share of the volume of the box it sits on. */
export const SMALL_VOLUME = 1 / 10;

/** The middle one of the three sizes of something small is at most this share of that of what it sits on: a thin board has little volume, but it is not small. */
export const SMALL_WIDTH = 0.4;

/** Lengths below this (relative to the size of the level, at least 1 mm) count as zero. */
const EPSILON = 1e-9;

/** Centres nearer to each other than this share of the smaller of the two things count as the same. */
const SAME_CENTRE = 0.02;

// ------------------------------------------------------------------------------------------------ input

export interface ExplodePart {
  readonly id: string;
  /** The part it lies in, or null at the top level. */
  readonly parent: string | null;
  /** The middle of the box around it, as solved. For an assembly: around everything in it. */
  readonly centre: Vec3;
  /** Half the size of that box in each direction. */
  readonly half: Vec3;
  readonly fixed?: boolean;
  /** The offset set by hand, as a vector of the view. */
  readonly offset?: Vec3;
}

/** What a joint gives the exploded view: the line its parts slide along or turn about. */
export interface ExplodeAxis {
  readonly point: Vec3;
  readonly direction: Vec3;
  /** The parts only turn about it: it counts for a part that sits around it (TURN_AXIS_SHARE). */
  readonly turns: boolean;
}

export interface ExplodeJoint {
  readonly id: string;
  /** The ids of the two parts; null is the geometry of the space itself, which never moves. */
  readonly a: string | null;
  readonly b: string | null;
  /** The line of the joint (jointExplodeAxis), or null when its type gives none or its geometry is not there. */
  readonly axis: ExplodeAxis | null;
  /** Where the joint is; the guide line of the part that hangs on it starts here. */
  readonly point?: Vec3;
}

/**
 * The line a joint gives the exploded view, or null: Z of the joint frame for a rigid, revolute, slider and cylindrical joint (the contact normal, the pin, the
 * rail), X for a pin-slot (its slot). Planar and ball joints give none. The sign is not decided here (a part moves away from its partner).
 */
export function jointExplodeAxis(spec: JointSpec, frameA: Frame, placementA: Placement = IDENTITY_PLACEMENT): ExplodeAxis | null {
  const local = LOCAL_AXIS[spec.type];
  if (local === "none") return null;
  const origin = composePlacements(placementA, jointOriginOnA(spec, frameA));
  const direction = applyDirection(origin, local === "x" ? [1, 0, 0] : [0, 0, 1]);
  return finite(direction) && finite(origin.move) && length(direction) > EPSILON ? { point: origin.move, direction, turns: spec.type === "revolute" } : null;
}

const LOCAL_AXIS: Readonly<Record<JointType, "x" | "z" | "none">> = { rigid: "z", revolute: "z", slider: "z", cylindrical: "z", pinSlot: "x", planar: "none", ball: "none" };

// ------------------------------------------------------------------------------------------------ plan

/** Where the automatic direction came from: a fixed part, the axis of a joint, the way across it, what it sits on, the centre of the level, the fixed axis, or nowhere. */
export type ExplodeSource = "fixed" | "axis" | "across" | "carrier" | "centre" | "fallback" | "none";

export interface ExplodeEntry {
  readonly id: string;
  readonly parent: string | null;
  /** What it hangs on by a joint or sits on, in the same level, or null. */
  readonly partner: string | null;
  /** The displacement inside its level at t = 1 without anything set by hand, what the partner does included. */
  readonly own: Vec3;
  /** The offsets set by hand: its own and those of the parts it hangs on. */
  readonly offset: Vec3;
  readonly source: ExplodeSource;
  /** The point its guide line joins: where its joint is, otherwise its centre. */
  readonly anchor: Vec3;
  /** Its box where it belongs. */
  readonly box: { readonly centre: Vec3; readonly half: Vec3 };
}

export interface ExplodePlan {
  /** Every part and body, parents before children and partners before what hangs on them. */
  readonly entries: readonly ExplodeEntry[];
}

const ZERO: Vec3 = [0, 0, 0];
const finite = (v: Vec3): boolean => v.every(Number.isFinite);
const centreOf = (p: ExplodePart): Vec3 => (finite(p.centre) ? p.centre : ZERO);
const boxOf = (p: ExplodePart): { centre: Vec3; half: Vec3 } => ({ centre: centreOf(p), half: finite(p.half) ? p.half : ZERO });
const radiusOf = (p: ExplodePart): number => (finite(p.half) ? length(p.half) : 0);

type Level = Map<string, Omit<ExplodeEntry, "id" | "parent" | "box">>;

/** What does not depend on t. Something with a centre that is no number is treated as lying at the origin; a chain of parents that is a circle ends at the top. */
export function planExplosion(partsIn: readonly ExplodePart[], jointsIn: readonly ExplodeJoint[]): ExplodePlan {
  const parts = new Map<string, ExplodePart>();
  for (const p of partsIn) if (!parts.has(p.id)) parts.set(p.id, p);
  const parentOf = parentsWithoutCircles(parts);
  const levels = new Map<string | null, ExplodePart[]>();
  for (const p of [...parts.values()].sort((x, y) => compareIds(x.id, y.id))) {
    const key = parentOf.get(p.id) ?? null;
    (levels.get(key) ?? levels.set(key, []).get(key)!).push(p);
  }
  const joints = jointsByLevel(jointsIn, parts, parentOf);

  const entries: ExplodeEntry[] = [];
  const open: (string | null)[] = [null];
  for (let parent = open.shift(); parent !== undefined; parent = open.shift()) {
    const members = levels.get(parent);
    if (!members) continue;
    for (const [id, entry] of explodeLevel(members, joints.get(parent) ?? [], (id) => (levels.get(id)?.length ?? 0) > 1)) {
      entries.push({ id, parent, box: boxOf(parts.get(id)!), ...entry });
      open.push(id);
    }
  }
  return { entries };
}

function parentsWithoutCircles(parts: ReadonlyMap<string, ExplodePart>): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const start of parts.keys()) {
    const trail = new Set<string>();
    for (let id: string | null = start; id !== null && !out.has(id); ) {
      trail.add(id);
      const parent: string | null = parts.get(id)!.parent;
      const known: string | null = parent !== null && parts.has(parent) && !trail.has(parent) ? parent : null;
      out.set(id, known);
      id = known;
    }
  }
  return out;
}

/** Every joint at the level it joins things of: a side inside another part of that level stands for that part. */
function jointsByLevel(joints: readonly ExplodeJoint[], parts: ReadonlyMap<string, ExplodePart>, parentOf: ReadonlyMap<string, string | null>): Map<string | null, ExplodeJoint[]> {
  const wayUp = (id: string): string[] => {
    const way: string[] = [];
    for (let at: string | null = id; at !== null; at = parentOf.get(at) ?? null) way.push(at);
    return way;
  };
  const out = new Map<string | null, ExplodeJoint[]>();
  const put = (level: string | null, joint: ExplodeJoint): void => void (out.get(level) ?? out.set(level, []).get(level)!).push(joint);
  for (const j of [...joints].sort((x, y) => compareIds(x.id, y.id))) {
    if (j.a === j.b || (j.a !== null && !parts.has(j.a)) || (j.b !== null && !parts.has(j.b))) continue;
    if (j.a === null || j.b === null) {
      put(parentOf.get((j.a ?? j.b)!) ?? null, j);
      continue;
    }
    const a = wayUp(j.a);
    const b = wayUp(j.b);
    while (a.length > 0 && b.length > 0 && a.at(-1) === b.at(-1)) {
      a.pop();
      b.pop();
    }
    // One lies in the other: nothing between them moves.
    if (a.length > 0 && b.length > 0) put(parentOf.get(a.at(-1)!) ?? null, { ...j, a: a.at(-1)!, b: b.at(-1)! });
  }
  return out;
}

/**
 * The displacement of everything for the slider position t (clamped to 0..1), in mm of the view. t = 0 gives zero for everything. `turnOf`: how the thing something
 * lies in is turned at the moment from where the plan was made; what lies in it moves the way it is turned.
 */
export function displacementsAt(plan: ExplodePlan, t: number, turnOf?: (parent: string) => Quat | null): Map<string, Vec3> {
  const s = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0;
  const out = new Map<string, Vec3>();
  for (const e of plan.entries) {
    const base = e.parent === null ? ZERO : (out.get(e.parent) ?? ZERO);
    if (s === 0) {
      out.set(e.id, base);
      continue;
    }
    const way = scale(add(e.own, e.offset), s);
    const turn = e.parent === null ? null : (turnOf?.(e.parent) ?? null);
    out.set(e.id, add(base, turn ? quatRotate(turn, way) : way));
  }
  return out;
}

/** Plan and displacement in one call. */
export const explode = (parts: readonly ExplodePart[], joints: readonly ExplodeJoint[], t: number): Map<string, Vec3> => displacementsAt(planExplosion(parts, joints), t);

/** What hangs on a part by joints or sits on it, directly or through others: it goes with it when that is dragged. */
export function hangingOn(plan: ExplodePlan, id: string): string[] {
  const on = new Set([id]);
  for (const e of plan.entries) if (e.partner !== null && on.has(e.partner)) on.add(e.id);
  on.delete(id);
  return [...on];
}

export interface GuideLine {
  readonly id: string;
  readonly from: Vec3;
  readonly to: Vec3;
}

/** Guide lines shorter than this are left out (mm). */
export const GUIDE_MIN = 1;

/**
 * The guide lines: for each part and body one straight line from the point where it belongs to the same point on it, where it is now. The point is that of its
 * joint, otherwise its centre; where it belongs moves with what it hangs on or lies in. A thing that still covers that point gets none: its line would run inside it.
 */
export function guideLinesOf(plan: ExplodePlan, displacements: ReadonlyMap<string, Vec3>): GuideLine[] {
  const at = (id: string | null): Vec3 => (id === null ? ZERO : (displacements.get(id) ?? ZERO));
  return plan.entries.flatMap((e) => {
    const from = add(e.anchor, at(e.partner ?? e.parent));
    const to = add(e.anchor, at(e.id));
    const middle = add(e.box.centre, at(e.id));
    const covered = from.every((v, i) => Math.abs(v - middle[i]!) < e.box.half[i]!);
    return covered || length(sub(to, from)) < GUIDE_MIN ? [] : [{ id: e.id, from, to }];
  });
}

// ------------------------------------------------------------------------------------------------ one level

interface Reach {
  /** The part this one was reached from, null = from the geometry of the space or nothing. */
  readonly from: string | null;
  readonly joint: ExplodeJoint | null;
}

/** The entries of one level, a part after the one it hangs on. */
function explodeLevel(members: readonly ExplodePart[], joints: readonly ExplodeJoint[], opens: (id: string) => boolean): Level {
  const byId = new Map(members.map((m) => [m.id, m]));
  const jointed = new Set(joints.flatMap((j) => [j.a, j.b]));
  const stacked = stackedMembers(members, EPSILON * Math.max(1, ...members.map(radiusOf)));
  const carriers = carriersOf(members, (m) => !m.fixed && !jointed.has(m.id) && !stacked.has(m.id));
  const free = members.filter((m) => !carriers.has(m.id));
  const mean = (list: readonly ExplodePart[]): Vec3 => scale(list.reduce<Vec3>((sum, m) => add(sum, centreOf(m)), ZERO), 1 / Math.max(1, list.length));
  const held = members.filter((m) => m.fixed);
  const levelCentre = mean(held.length > 0 ? held : free);
  let size = 0;
  for (const m of members) size = Math.max(size, length(sub(centreOf(m), levelCentre)) + radiusOf(m));
  const eps = EPSILON * Math.max(1, size);

  const edges = new Map<string, { joint: ExplodeJoint; other: string | null }[]>();
  const link = (at: string, joint: ExplodeJoint, other: string | null): void => void (edges.get(at) ?? edges.set(at, []).get(at)!).push({ joint, other });
  for (const j of joints) {
    if (j.a !== null) link(j.a, j, j.b);
    if (j.b !== null) link(j.b, j, j.a);
  }
  const { reach, order } = walkJoints(free, edges);

  // One after the other along the fixed axis, each by the size of the biggest of them.
  const stackStep = EXPLODE_FACTOR * 2 * Math.max(0, ...members.filter((m) => stacked.has(m.id)).map(radiusOf));
  /** Away from the centre of the level, in proportion to the distance. */
  const radial = (m: ExplodePart): { vector: Vec3; source: ExplodeSource } => {
    const v = sub(centreOf(m), levelCentre);
    const rank = stacked.get(m.id) ?? 0;
    const vector = scale(v, EXPLODE_FACTOR);
    if (rank > 0) return { vector: add(vector, scale(EXPLODE_FALLBACK_AXIS, stackStep * rank)), source: "fallback" };
    return length(v) > eps ? { vector, source: "centre" } : { vector: ZERO, source: "none" };
  };

  /** How much room a thing takes: one that comes apart itself takes more, by the same factor. */
  const room = (p: ExplodePart): number => radiusOf(p) * (opens(p.id) ? 1 + EXPLODE_FACTOR : 1);

  const out: Level = new Map();
  for (const id of order) {
    const m = byId.get(id)!;
    const { from, joint } = reach.get(id)!;
    const partner = from === null ? undefined : byId.get(from);
    const base = from === null ? undefined : out.get(from);
    const settle = (vector: Vec3, source: ExplodeSource): void => {
      const dragged = m.fixed || !m.offset || !finite(m.offset) ? ZERO : m.offset;
      out.set(id, {
        partner: from,
        own: m.fixed ? ZERO : add(base?.own ?? ZERO, vector),
        offset: m.fixed ? ZERO : add(base?.offset ?? ZERO, dragged),
        source: m.fixed ? "fixed" : source,
        anchor: (joint && joint.point && finite(joint.point) ? joint.point : null) ?? centreOf(m),
      });
    };
    if (m.fixed) settle(ZERO, "fixed");
    // Alone there is nothing to move away from.
    else if (free.length < 2) settle(ZERO, "none");
    else if (joint === null) {
      const { vector, source } = radial(m);
      settle(vector, source);
    } else {
      const away = sub(centreOf(m), partner ? centreOf(partner) : levelCentre);
      const found = jointDirection(m, joint.axis, away, eps);
      // The way is made of the size of both; the geometry of the space is as big as the level.
      const step = EXPLODE_FACTOR * (room(m) + (partner ? room(partner) : size));
      if (found) settle(scale(found.direction, step), found.source);
      else if (length(away) > eps) settle(scale(away, step / length(away)), "centre");
      else settle(scale(EXPLODE_FALLBACK_AXIS, step), "fallback");
    }
  }
  // What sits on something comes off it as far as a joint would take it, and comes after it here: the bigger one of the two is always there already.
  for (const { member: m, on, axis, side, depth } of carriers.values()) {
    const base = out.get(on.id)!;
    const step = side * (depth + EXPLODE_FACTOR * (room(m) + room(on)));
    const way: Vec3 = [axis === 0 ? step : 0, axis === 1 ? step : 0, axis === 2 ? step : 0];
    out.set(m.id, { partner: on.id, own: add(base.own, way), offset: add(base.offset, m.offset && finite(m.offset) ? m.offset : ZERO), source: "carrier", anchor: centreOf(m) });
  }
  return out;
}

interface Carried {
  readonly member: ExplodePart;
  /** What it sits on. */
  readonly on: ExplodePart;
  /** The one axis along which its centre lies outside the box of the other, and on which side. */
  readonly axis: 0 | 1 | 2;
  readonly side: 1 | -1;
  /** How far the two boxes overlap along that axis. */
  readonly depth: number;
}

/**
 * What sits on something much bigger, by id, the bigger ones first. Of several big ones the nearest counts (the gap between the boxes), then the biggest, then the
 * order of the ids. Further away than its own length nothing sits on anything.
 */
function carriersOf(members: readonly ExplodePart[], may: (m: ExplodePart) => boolean): Map<string, Carried> {
  const volume = new Map(members.map((m) => [m.id, finite(m.half) ? 8 * m.half[0] * m.half[1] * m.half[2] : 0]));
  const middle = (p: ExplodePart): number => [...p.half].sort((a, b) => a - b)[1]!;
  const bySize = members.filter((m) => finite(m.half)).sort((a, b) => volume.get(b.id)! - volume.get(a.id)! || compareIds(a.id, b.id));
  const out = new Map<string, Carried>();
  for (const m of bySize) {
    if (!may(m)) continue;
    const width = middle(m);
    const near = 2 * Math.max(...m.half);
    let best: Carried | undefined;
    let bestGap = Infinity;
    for (const on of bySize) {
      if (!(volume.get(on.id)! > 0) || volume.get(m.id)! > SMALL_VOLUME * volume.get(on.id)!) break;
      if (width > SMALL_WIDTH * middle(on)) continue;
      const away = sub(centreOf(m), centreOf(on));
      const outside = ([0, 1, 2] as const).filter((i) => Math.abs(away[i]) > on.half[i]);
      if (outside.length !== 1) continue;
      const axis = outside[0]!;
      const space = Math.abs(away[axis]) - on.half[axis] - m.half[axis];
      const gap = Math.max(0, space);
      // The biggest come first, so on a tie the one found first stays.
      if (gap > near || gap >= bestGap - EPSILON * Math.max(1, near)) continue;
      best = { member: m, on, axis, side: away[axis] < 0 ? -1 : 1, depth: Math.max(0, -space) };
      bestGap = gap;
    }
    if (best) out.set(m.id, best);
  }
  return out;
}

/** The direction a joint gives a part, or null when its type gives none: the one rule for bolts, wheels, doors and drawers. */
function jointDirection(m: ExplodePart, axis: ExplodeAxis | null, away: Vec3, eps: number): { direction: Vec3; source: ExplodeSource } | null {
  if (!axis || !finite(axis.direction) || !finite(axis.point) || !(length(axis.direction) > EPSILON)) return null;
  const unit = scale(axis.direction, 1 / length(axis.direction));
  const across = (v: Vec3): Vec3 => sub(v, scale(unit, dot(v, unit)));
  if (axis.turns) {
    const off = length(across(sub(centreOf(m), axis.point)));
    if (off > TURN_AXIS_SHARE * reachAcross(m, unit) + eps) {
      const side = across(away);
      // The partner lies on the same line: away from the axis itself then.
      const direction = length(side) > eps ? side : across(sub(centreOf(m), axis.point));
      return { direction: scale(direction, 1 / length(direction)), source: "across" };
    }
  }
  // An offset square to the axis decides nothing: the way the axis points then.
  return { direction: dot(unit, away) < -eps ? scale(unit, -1) : unit, source: "axis" };
}

/** How far a box reaches from its centre across an axis (a unit vector): the corner that is furthest from the line through the centre. */
function reachAcross(m: ExplodePart, unit: Vec3): number {
  if (!finite(m.half)) return 0;
  const [x, y, z] = m.half;
  const corners: Vec3[] = [[x, y, z], [x, y, -z], [x, -y, z], [-x, y, z]];
  return Math.max(...corners.map((c) => length(sub(c, scale(unit, dot(c, unit))))));
}

/** Walks the joints from the parts that stay, then from those the space holds, then from the biggest of each group nothing else reaches. Every member is in the order once. */
function walkJoints(members: readonly ExplodePart[], edges: ReadonlyMap<string, { joint: ExplodeJoint; other: string | null }[]>): { reach: ReadonlyMap<string, Reach>; order: readonly string[] } {
  const reach = new Map<string, Reach>();
  const order: string[] = [];
  const seed = (id: string, joint: ExplodeJoint | null): void => {
    reach.set(id, { from: null, joint });
    order.push(id);
  };
  let head = 0;
  const run = (): void => {
    for (; head < order.length; head++) {
      const from = order[head]!;
      for (const { joint, other } of edges.get(from) ?? []) {
        if (other === null || reach.has(other)) continue;
        reach.set(other, { from, joint });
        order.push(other);
      }
    }
  };
  for (const m of members) if (m.fixed) seed(m.id, null);
  for (const m of members) {
    if (m.fixed) continue;
    const bySpace = (edges.get(m.id) ?? []).filter((e) => e.other === null);
    // A joint with an axis wins over one without, so the part slides where it can.
    const best = bySpace.find((e) => e.joint.axis !== null) ?? bySpace[0];
    if (best) seed(m.id, best.joint);
  }
  run();
  for (const m of [...members].sort((x, y) => radiusOf(y) - radiusOf(x) || compareIds(x.id, y.id))) {
    if (reach.has(m.id)) continue;
    seed(m.id, null);
    run();
  }
  return { reach, order };
}

/**
 * The things whose centre is that of another one, by id: 0 for the one that keeps its way (a fixed one, else the biggest), then 1, 2, 3 for the others, so none
 * of them ends up in another. Found with a grid, so a level of many bodies costs no more than its length.
 */
function stackedMembers(members: readonly ExplodePart[], eps: number): Map<string, number> {
  const out = new Map<string, number>();
  if (members.length < 2) return out;
  const near = (a: ExplodePart, b: ExplodePart): boolean => length(sub(centreOf(a), centreOf(b))) <= Math.max(eps, SAME_CENTRE * Math.min(radiusOf(a), radiusOf(b)));
  const cell = Math.max(eps, SAME_CENTRE * Math.max(...members.map(radiusOf)));
  const key = (v: Vec3, dx = 0, dy = 0, dz = 0): string => `${Math.floor(v[0] / cell) + dx},${Math.floor(v[1] / cell) + dy},${Math.floor(v[2] / cell) + dz}`;
  const grid = new Map<string, ExplodePart[]>();
  const counts = new Map<string, number>();
  const leading = [...members].sort((x, y) => Number(y.fixed ?? false) - Number(x.fixed ?? false) || radiusOf(y) - radiusOf(x) || compareIds(x.id, y.id));
  for (const m of leading) {
    const c = centreOf(m);
    let found: ExplodePart | undefined;
    for (let dx = -1; dx <= 1 && !found; dx++)
      for (let dy = -1; dy <= 1 && !found; dy++) for (let dz = -1; dz <= 1 && !found; dz++) found = grid.get(key(c, dx, dy, dz))?.find((o) => near(o, m));
    if (found) {
      const n = (counts.get(found.id) ?? 0) + 1;
      counts.set(found.id, n);
      out.set(found.id, 0);
      out.set(m.id, n);
    } else (grid.get(key(c)) ?? grid.set(key(c), []).get(key(c))!).push(m);
  }
  return out;
}
