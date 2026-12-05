// Automatic constraints for a whole sketch ("Abhängigkeiten automatisch setzen"): from the geometry as it stands, the constraints the user
// most likely means. Pure: a sketch in, a list of proposals out. No engine, no document, no zoom.
//
// The tolerances are fixed numbers in mm and degrees. They are never derived from the zoom of the view or from the size of the sketch (a
// threshold that follows the zoom would give a different answer for the same sketch), and no setting changes them.
//
// What is proposed, in this order of priority (the engine drops from the end of the list what would repeat or contradict what is there):
//   1. coincident      two different end points (or free points) that lie within the point tolerance
//   2. pointOnCurve    an end point (or free point) that lies on a line, circle, arc or ellipse, not at the curve's own end
//   3. horizontal / vertical   a line within the angle tolerance of an axis
//   4. tangent         a line and an arc, or two arcs, that end at one point and run on with the same tangent
//   5. perpendicular   two lines that end at one point and stand at a right angle
//   6. parallel        the other lines per direction, as a chain (a line is parallel to the next in the class, not to every other)
//   7. concentric      circles, arcs and ellipses whose centres lie within the point tolerance
// Never proposed: equal, symmetric, midpoint, curvature, fix and dimensions. Nothing replaces geometry or a constraint that is there.
//
// This module also leaves out what the constraints already in the sketch, or the proposals made before, say anyway (a third point at the same
// place, a perpendicular between a horizontal and a vertical line, a parallel that two perpendiculars to one line give). That keeps the list
// short; whatever else would repeat or contradict is left to the engine's check of the proposals (sketch.solve proposals).
//
// Not covered yet: ellipse arcs, conics and splines as the curve a point lies on, and as curves that run on tangentially (their end points still
// take part in the coincident and point-on-curve rules); the origin, the axes and projected geometry are no target; the copies a pattern makes
// are left out (the pattern owns their place).
import type { ConstraintProposal } from "./editors.ts";

/** Two points closer than this (mm) are taken to mean the same place; also how far from a curve a point still counts as lying on it. */
export const AUTO_POINT_TOLERANCE_MM = 0.05;
/** Two directions that differ by no more than this (degrees) are taken to mean the same direction (or a right angle). */
export const AUTO_ANGLE_TOLERANCE_DEG = 0.5;

/** A little slack so a value exactly at a tolerance (0.05 mm, 0.5 deg) is inside whatever the rounding of the arithmetic does. */
const SLACK = 1e-9;

// ------------------------------------------------------------------------------------------------ what the function reads

/**
 * The parts of a sketch the rules read: the document's SketchData and the editor's SketchView both have this shape, so either goes in. Points
 * carry the solved coordinates (the view's do; the document keeps the solved ones too).
 */
export interface AutoSketch {
  readonly points: readonly { readonly id: string; readonly x: number; readonly y: number }[];
  readonly lines: readonly { readonly id: string; readonly p1: string; readonly p2: string }[];
  readonly circles: readonly { readonly id: string; readonly center: string; readonly radius: number }[];
  readonly arcs?: readonly { readonly id: string; readonly center: string; readonly start: string; readonly end: string }[];
  readonly ellipses?: readonly { readonly id: string; readonly center: string; readonly majorEnd: string; readonly minorEnd: string }[];
  readonly ellipseArcs?: readonly { readonly id: string; readonly center: string; readonly majorEnd: string; readonly minorEnd: string; readonly start: string; readonly end: string }[];
  readonly conics?: readonly { readonly id: string; readonly start: string; readonly apex: string; readonly end: string }[];
  readonly splines?: readonly { readonly id: string; readonly poles: readonly string[]; readonly periodic?: true; readonly fit?: readonly { readonly point: string }[] }[];
  readonly texts?: readonly { readonly id: string; readonly anchor: string; readonly direction: string }[];
  readonly patterns?: readonly { readonly instances: readonly { readonly copies: readonly string[] }[] }[];
  /** The constraints that are there (the geometric ones count; dimensions are ignored here, the engine weighs them). */
  readonly constraints: readonly { readonly kind: string; readonly refs: readonly string[] }[];
}

// ------------------------------------------------------------------------------------------------ small tools

/** Union-find over ids. */
class Groups {
  private readonly parent = new Map<string, string>();

  find(id: string): string {
    let root = id;
    for (let next = this.parent.get(root); next !== undefined; next = this.parent.get(root)) root = next;
    // Path compression: everything on the way points at the root.
    for (let at = id; at !== root; ) {
      const next = this.parent.get(at)!;
      this.parent.set(at, root);
      at = next;
    }
    return root;
  }

  same(a: string, b: string): boolean {
    return this.find(a) === this.find(b);
  }

  /** Joins the two; false when they were joined already. */
  union(a: string, b: string): boolean {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return false;
    this.parent.set(rb, ra);
    return true;
  }
}

/**
 * The directions of lines as classes (parallel lines are one class) with the right-angle relation between classes. The class of the horizontal
 * lines is the virtual line "@H", that of the vertical ones "@V"; they stand at a right angle to each other. Two classes that are both at a
 * right angle to a third are one class (in a plane), so a rectangle turned by 30 degrees needs three of its four right angles, and its
 * opposite sides need no parallel at all.
 */
class Directions {
  private readonly groups = new Groups();
  private readonly perps: [string, string][] = [];

  constructor() {
    this.perps.push(["@H", "@V"]);
  }

  same(a: string, b: string): boolean {
    return this.groups.same(a, b);
  }

  perpendicular(a: string, b: string): boolean {
    const ra = this.groups.find(a);
    const rb = this.groups.find(b);
    return this.perps.some(([p, q]) => {
      const rp = this.groups.find(p);
      const rq = this.groups.find(q);
      return (rp === ra && rq === rb) || (rp === rb && rq === ra);
    });
  }

  /** The two are parallel from now on. */
  parallel(a: string, b: string): void {
    // Two classes that are the horizontal and the vertical one never join (that would be a contradiction in what is there); the geometry says otherwise.
    if (this.groups.same(a, b)) return;
    const h = this.groups.find("@H");
    const v = this.groups.find("@V");
    const ra = this.groups.find(a);
    const rb = this.groups.find(b);
    if ((ra === h && rb === v) || (ra === v && rb === h)) return;
    this.groups.union(a, b);
    this.close();
  }

  /** The two stand at a right angle from now on. */
  rightAngle(a: string, b: string): void {
    if (this.groups.same(a, b)) return;
    this.perps.push([a, b]);
    this.close();
  }

  /** Everything at a right angle to one class is one class: joins until nothing joins any more. */
  private close(): void {
    for (let again = true; again; ) {
      again = false;
      const around = new Map<string, string>();
      for (const [p, q] of this.perps) {
        for (const [from, to] of [[p, q], [q, p]] as const) {
          const root = this.groups.find(from);
          const other = around.get(root);
          if (other === undefined) around.set(root, to);
          else if (this.groups.union(other, to)) again = true;
        }
      }
    }
  }
}

/** The angle (0 to 90 degrees) between two lines given by their directions, whichever way each of them points. */
function acuteAngle(ax: number, ay: number, bx: number, by: number): number {
  const cross = Math.abs(ax * by - ay * bx);
  const dot = Math.abs(ax * bx + ay * by);
  return (Math.atan2(cross, dot) * 180) / Math.PI;
}

/** The direction of a line as an angle against the u axis, 0 (included) to 180 (excluded) degrees. */
function directionAngle(dx: number, dy: number): number {
  const a = (Math.atan2(dy, dx) * 180) / Math.PI;
  return ((a % 180) + 180) % 180;
}

/** The pairs of items (by index, i < j) that lie within `tol` of each other, in the order of i and then j. Hashed on a grid: linear for a spread-out sketch. */
function closePairs(items: readonly { readonly x: number; readonly y: number }[], tol: number): [number, number][] {
  const cell = (v: number) => Math.floor(v / tol);
  const grid = new Map<string, number[]>();
  items.forEach((p, i) => {
    const key = `${cell(p.x)},${cell(p.y)}`;
    const list = grid.get(key);
    if (list) list.push(i);
    else grid.set(key, [i]);
  });
  const pairs: [number, number][] = [];
  items.forEach((p, i) => {
    const cx = cell(p.x);
    const cy = cell(p.y);
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        for (const j of grid.get(`${gx},${gy}`) ?? []) {
          if (j > i && Math.hypot(items[j]!.x - p.x, items[j]!.y - p.y) <= tol + SLACK) pairs.push([i, j]);
        }
      }
    }
  });
  return pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

// ------------------------------------------------------------------------------------------------ the curves

type Pt = { readonly id: string; readonly x: number; readonly y: number };

/** The curves the rules work with, with the ids of the points they are made of. */
type Curve =
  | { readonly kind: "line"; readonly id: string; readonly a: string; readonly b: string }
  | { readonly kind: "circle"; readonly id: string; readonly centre: string; readonly radius: number }
  | { readonly kind: "arc"; readonly id: string; readonly centre: string; readonly start: string; readonly end: string }
  | { readonly kind: "ellipse"; readonly id: string; readonly centre: string; readonly major: string; readonly minor: string };

/** Every point id a curve is made of (the group of a point that is one of these lies on the curve already). */
function ownPoints(c: Curve): string[] {
  switch (c.kind) {
    case "line":
      return [c.a, c.b];
    case "circle":
      return [c.centre];
    case "arc":
      return [c.centre, c.start, c.end];
    case "ellipse":
      return [c.centre, c.major, c.minor];
  }
}

/** Whether a point at (x, y) lies on the curve within `tol`, and not at one of its ends (an end is the business of the coincident rule). */
function lies(c: Curve, at: Pt, point: (id: string) => Pt | undefined, tol: number): boolean {
  const distance = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y);
  switch (c.kind) {
    case "line": {
      const a = point(c.a);
      const b = point(c.b);
      if (!a || !b) return false;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len <= tol) return false;
      const across = Math.abs((at.x - a.x) * dy - (at.y - a.y) * dx) / len;
      const along = ((at.x - a.x) * dx + (at.y - a.y) * dy) / (len * len);
      return across <= tol + SLACK && along > 0 && along < 1 && distance(at, a) > tol && distance(at, b) > tol;
    }
    case "circle": {
      const m = point(c.centre);
      return m !== undefined && Math.abs(distance(at, m) - c.radius) <= tol + SLACK;
    }
    case "arc": {
      const m = point(c.centre);
      const s = point(c.start);
      const e = point(c.end);
      if (!m || !s || !e) return false;
      const radius = distance(s, m);
      if (Math.abs(distance(at, m) - radius) > tol + SLACK || distance(at, s) <= tol || distance(at, e) <= tol) return false;
      // The arc runs counter-clockwise from its start to its end; a point on the circle lies on it when it is reached before the end.
      const turn = (from: Pt, to: Pt) => {
        const full = 2 * Math.PI;
        return ((((Math.atan2(to.y - m.y, to.x - m.x) - Math.atan2(from.y - m.y, from.x - m.x)) % full) + full) % full);
      };
      const sweep = turn(s, e) || 2 * Math.PI;
      return turn(s, at) <= sweep;
    }
    case "ellipse": {
      const m = point(c.centre);
      const major = point(c.major);
      const minor = point(c.minor);
      if (!m || !major || !minor) return false;
      const a = distance(major, m);
      const b = distance(minor, m);
      if (a <= tol || b <= tol) return false;
      const ux = (major.x - m.x) / a;
      const uy = (major.y - m.y) / a;
      const vx = (minor.x - m.x) / b;
      const vy = (minor.y - m.y) / b;
      // The axes of an ellipse of the sketch stand at a right angle; one that does not is left alone.
      if (Math.abs(ux * vx + uy * vy) > 0.01) return false;
      const u = (at.x - m.x) * ux + (at.y - m.y) * uy;
      const v = (at.x - m.x) * vx + (at.y - m.y) * vy;
      const residual = (u / a) ** 2 + (v / b) ** 2 - 1;
      const slope = 2 * Math.hypot(u / (a * a), v / (b * b));
      // First-order distance to the curve (residual over the length of its gradient): exact enough at the tolerance this small.
      return slope > 0 && Math.abs(residual) / slope <= tol + SLACK;
    }
  }
}

// ------------------------------------------------------------------------------------------------ the rules

/**
 * The constraints proposed for a sketch, most wanted first (see the list at the top of this file). Never throws for a sketch it does not
 * understand: what it cannot read it leaves out.
 */
export function proposeAutoConstraints(sketch: AutoSketch): ConstraintProposal[] {
  const tol = AUTO_POINT_TOLERANCE_MM;
  const angleTol = AUTO_ANGLE_TOLERANCE_DEG + SLACK;
  const points = new Map<string, Pt>(sketch.points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)).map((p): [string, Pt] => [p.id, p]));
  const point = (id: string): Pt | undefined => points.get(id);

  // ---- what is derived: the copies of a pattern are placed by the pattern, so they and their points are no target.
  const copies = new Set<string>(sketch.patterns?.flatMap((p) => p.instances.flatMap((i) => i.copies)) ?? []);
  const derived = new Set<string>(copies);
  const lineOf = new Map(sketch.lines.map((l) => [l.id, l]));
  const arcOf = new Map((sketch.arcs ?? []).map((a) => [a.id, a]));
  const circleOf = new Map(sketch.circles.map((c) => [c.id, c]));
  const ellipseOf = new Map((sketch.ellipses ?? []).map((e) => [e.id, e]));
  for (const id of copies) {
    const line = lineOf.get(id);
    if (line) [line.p1, line.p2].forEach((p) => derived.add(p));
    const arc = arcOf.get(id);
    if (arc) [arc.center, arc.start, arc.end].forEach((p) => derived.add(p));
    const circle = circleOf.get(id);
    if (circle) derived.add(circle.center);
    const ellipse = ellipseOf.get(id);
    if (ellipse) [ellipse.center, ellipse.majorEnd, ellipse.minorEnd].forEach((p) => derived.add(p));
  }

  const lines = sketch.lines.filter((l) => !derived.has(l.id) && point(l.p1) && point(l.p2));
  const curves: Curve[] = [
    ...lines.map((l): Curve => ({ kind: "line", id: l.id, a: l.p1, b: l.p2 })),
    ...sketch.circles.filter((c) => !derived.has(c.id) && point(c.center) && c.radius > 0).map((c): Curve => ({ kind: "circle", id: c.id, centre: c.center, radius: c.radius })),
    ...(sketch.arcs ?? []).filter((a) => !derived.has(a.id) && point(a.center) && point(a.start) && point(a.end)).map((a): Curve => ({ kind: "arc", id: a.id, centre: a.center, start: a.start, end: a.end })),
    ...(sketch.ellipses ?? []).filter((e) => !derived.has(e.id) && point(e.center) && point(e.majorEnd) && point(e.minorEnd)).map((e): Curve => ({ kind: "ellipse", id: e.id, centre: e.center, major: e.majorEnd, minor: e.minorEnd })),
  ];

  // ---- the roles of the points: an "end" is where a curve with ends stops, "used" is every point something refers to.
  const ends = new Map<string, Set<string>>();
  const markEnd = (pointId: string, curveId: string) => {
    const set = ends.get(pointId);
    if (set) set.add(curveId);
    else ends.set(pointId, new Set([curveId]));
  };
  const used = new Set<string>();
  for (const l of sketch.lines) {
    markEnd(l.p1, l.id);
    markEnd(l.p2, l.id);
    used.add(l.p1).add(l.p2);
  }
  for (const c of sketch.circles) used.add(c.center);
  for (const a of sketch.arcs ?? []) {
    markEnd(a.start, a.id);
    markEnd(a.end, a.id);
    [a.center, a.start, a.end].forEach((p) => used.add(p));
  }
  for (const e of sketch.ellipses ?? []) [e.center, e.majorEnd, e.minorEnd].forEach((p) => used.add(p));
  for (const e of sketch.ellipseArcs ?? []) {
    markEnd(e.start, e.id);
    markEnd(e.end, e.id);
    [e.center, e.majorEnd, e.minorEnd, e.start, e.end].forEach((p) => used.add(p));
  }
  for (const o of sketch.conics ?? []) {
    markEnd(o.start, o.id);
    markEnd(o.end, o.id);
    [o.start, o.apex, o.end].forEach((p) => used.add(p));
  }
  for (const n of sketch.splines ?? []) {
    n.poles.forEach((p) => used.add(p));
    n.fit?.forEach((f) => used.add(f.point));
    if (!n.periodic && n.poles.length > 0) {
      // The curve ends at the first and last pole (a fit point spline: at its first and last fit point).
      const first = n.fit?.[0]?.point ?? n.poles[0]!;
      const last = n.fit?.[n.fit.length - 1]?.point ?? n.poles[n.poles.length - 1]!;
      markEnd(first, n.id);
      markEnd(last, n.id);
    }
  }
  for (const t of sketch.texts ?? []) used.add(t.anchor).add(t.direction);
  // A point that is an end of a curve or belongs to nothing at all can be joined to others; a centre, an apex or an inner pole cannot.
  const candidates: Pt[] = sketch.points.filter((p) => points.has(p.id) && !derived.has(p.id) && (ends.has(p.id) || !used.has(p.id)));

  // ---- what is there: points that are joined, curves that are tied together.
  const joined = new Groups();
  const tied = new Set<string>(); // "a|b" of curves with a tangent or a curvature constraint
  const onCurve = new Set<string>(); // "<point group root>|<curve>" for a pointOnCurve constraint
  const existingOnCurve: [string, string][] = [];
  const concentric = new Groups();
  const directions = new Directions();
  const lineByPoints = new Map(sketch.lines.map((l) => [pairKey(l.p1, l.p2), l.id]));
  const direction = (ref: string): string => (ref === "@axisU" ? "@H" : ref === "@axisV" ? "@V" : ref);
  const lineOfRefs = (refs: readonly string[]): string | undefined => (refs.length === 1 ? refs[0] : refs.length === 2 ? lineByPoints.get(pairKey(refs[0]!, refs[1]!)) : undefined);
  const aligned = new Set<string>(); // lines that are horizontal or vertical already by a constraint of the sketch
  for (const c of sketch.constraints) {
    switch (c.kind) {
      case "coincident":
        if (c.refs.length === 2) joined.union(c.refs[0]!, c.refs[1]!);
        break;
      case "pointOnCurve":
        if (c.refs.length === 2) existingOnCurve.push([c.refs[0]!, c.refs[1]!]);
        break;
      case "tangent":
      case "curvature":
        if (c.refs.length === 2) tied.add(pairKey(c.refs[0]!, c.refs[1]!));
        break;
      case "concentric":
        if (c.refs.length === 2) concentric.union(c.refs[0]!, c.refs[1]!);
        break;
      case "horizontal":
      case "vertical": {
        const line = lineOfRefs(c.refs);
        if (line !== undefined) {
          directions.parallel(line, c.kind === "horizontal" ? "@H" : "@V");
          aligned.add(line);
        }
        break;
      }
      case "parallel":
      case "collinear":
        if (c.refs.length === 2) directions.parallel(direction(c.refs[0]!), direction(c.refs[1]!));
        break;
      case "perpendicular":
        if (c.refs.length === 2) directions.rightAngle(direction(c.refs[0]!), direction(c.refs[1]!));
        break;
    }
  }

  const out: ConstraintProposal[] = [];

  // ---- 1. coincident
  const sharesCurve = (a: string, b: string): boolean => {
    const ea = ends.get(a);
    const eb = ends.get(b);
    return ea !== undefined && eb !== undefined && [...ea].some((id) => eb.has(id));
  };
  for (const [i, j] of closePairs(candidates, tol)) {
    const a = candidates[i]!;
    const b = candidates[j]!;
    // Two ends of one curve: joining them would fold the curve to nothing.
    if (a.id === b.id || sharesCurve(a.id, b.id) || joined.same(a.id, b.id)) continue;
    joined.union(a.id, b.id);
    out.push({ kind: "coincident", refs: [a.id, b.id] });
  }

  // ---- 2. pointOnCurve
  for (const [p, c] of existingOnCurve) onCurve.add(`${joined.find(p)}|${c}`);
  for (const p of candidates) {
    for (const c of curves) {
      if (!lies(c, p, point, tol)) continue;
      const group = joined.find(p.id);
      // The point belongs to the curve already (it is one of its points, or joined to one) or a constraint puts it there.
      if (ownPoints(c).some((own) => joined.find(own) === group)) continue;
      if (onCurve.has(`${group}|${c.id}`)) continue;
      onCurve.add(`${group}|${c.id}`);
      out.push({ kind: "pointOnCurve", refs: [p.id, c.id] });
    }
  }

  // ---- 3. horizontal and vertical
  const angleOf = new Map<string, number>();
  for (const l of lines) {
    const a = point(l.p1)!;
    const b = point(l.p2)!;
    if (Math.hypot(b.x - a.x, b.y - a.y) <= tol || joined.same(l.p1, l.p2)) continue;
    angleOf.set(l.id, directionAngle(b.x - a.x, b.y - a.y));
  }
  for (const l of lines) {
    const angle = angleOf.get(l.id);
    if (angle === undefined || aligned.has(l.id)) continue;
    const horizontal = angle <= angleTol || 180 - angle <= angleTol;
    const vertical = Math.abs(angle - 90) <= angleTol;
    if (!horizontal && !vertical) continue;
    const mine = horizontal ? "@H" : "@V";
    const other = horizontal ? "@V" : "@H";
    // Already that direction by what is there, or a right angle to a line of the other direction: nothing to say.
    if (directions.same(l.id, mine) || directions.perpendicular(l.id, other)) continue;
    directions.parallel(l.id, mine);
    out.push({ kind: horizontal ? "horizontal" : "vertical", refs: [l.id] });
  }

  // ---- where curves meet: the curves that end in one group of joined points
  type Meeting = { readonly curve: Curve & { readonly kind: "line" | "arc" }; readonly end: string };
  const meetings = new Map<string, Meeting[]>();
  const meet = (c: Meeting["curve"], end: string) => {
    const root = joined.find(end);
    const list = meetings.get(root);
    if (list) list.push({ curve: c, end });
    else meetings.set(root, [{ curve: c, end }]);
  };
  for (const c of curves) {
    if (c.kind === "line") {
      meet(c, c.a);
      meet(c, c.b);
    } else if (c.kind === "arc") {
      meet(c, c.start);
      meet(c, c.end);
    }
  }
  /** The curves that meet in exactly one group (two lines joined at both ends lie on each other: no direction to speak of). */
  const meetingGroups = new Map<string, Set<string>>();
  for (const [root, list] of meetings) {
    for (const x of list) for (const y of list) if (x.curve.id < y.curve.id) {
      const key = pairKey(x.curve.id, y.curve.id);
      const set = meetingGroups.get(key);
      if (set) set.add(root);
      else meetingGroups.set(key, new Set([root]));
    }
  }
  /** The direction of a curve where it ends at `end`, as a vector (a line: along it; an arc: at a right angle to the radius). */
  const tangentAt = (m: Meeting): [number, number] | null => {
    const e = point(m.end)!;
    if (m.curve.kind === "line") {
      const a = point(m.curve.a)!;
      const b = point(m.curve.b)!;
      return [b.x - a.x, b.y - a.y];
    }
    const centre = point(m.curve.centre)!;
    const rx = e.x - centre.x;
    const ry = e.y - centre.y;
    return Math.hypot(rx, ry) <= tol ? null : [-ry, rx];
  };

  // ---- 4. tangent
  const runningOn = new Groups(); // curves already tangent to each other at a meeting point: "<root>#<curve>"
  for (const [root, list] of meetings) {
    const distinct = new Set(list.map((m) => m.curve.id));
    if (distinct.size < 2) continue;
    // What is tangent there already: what the sketch says, and what was proposed (a third curve that runs on with the same tangent follows).
    for (const x of list) for (const y of list) if (x.curve.id < y.curve.id && tied.has(pairKey(x.curve.id, y.curve.id))) runningOn.union(`${root}#${x.curve.id}`, `${root}#${y.curve.id}`);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const x = list[i]!;
        const y = list[j]!;
        if (x.curve.id === y.curve.id || (x.curve.kind === "line" && y.curve.kind === "line")) continue;
        if (meetingGroups.get(pairKey(x.curve.id, y.curve.id))?.size !== 1) continue;
        if (tied.has(pairKey(x.curve.id, y.curve.id)) || runningOn.same(`${root}#${x.curve.id}`, `${root}#${y.curve.id}`)) continue;
        const tx = tangentAt(x);
        const ty = tangentAt(y);
        if (!tx || !ty || Math.hypot(...tx) <= tol || Math.hypot(...ty) <= tol) continue;
        if (acuteAngle(tx[0], tx[1], ty[0], ty[1]) > angleTol) continue;
        runningOn.union(`${root}#${x.curve.id}`, `${root}#${y.curve.id}`);
        tied.add(pairKey(x.curve.id, y.curve.id));
        out.push({ kind: "tangent", refs: [x.curve.id, y.curve.id] });
      }
    }
  }

  // ---- 5. perpendicular
  for (const [, list] of meetings) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const x = list[i]!;
        const y = list[j]!;
        if (x.curve.kind !== "line" || y.curve.kind !== "line" || x.curve.id === y.curve.id) continue;
        if (meetingGroups.get(pairKey(x.curve.id, y.curve.id))?.size !== 1) continue;
        const tx = tangentAt(x);
        const ty = tangentAt(y);
        if (!tx || !ty || Math.hypot(...tx) <= tol || Math.hypot(...ty) <= tol) continue;
        if (90 - acuteAngle(tx[0], tx[1], ty[0], ty[1]) > angleTol) continue;
        if (directions.perpendicular(x.curve.id, y.curve.id) || directions.same(x.curve.id, y.curve.id)) continue;
        directions.rightAngle(x.curve.id, y.curve.id);
        out.push({ kind: "perpendicular", refs: [x.curve.id, y.curve.id] });
      }
    }
  }

  // ---- 6. parallel: the lines that are not horizontal or vertical, per direction, as a chain
  const free = lines
    .filter((l) => angleOf.has(l.id) && !directions.same(l.id, "@H") && !directions.same(l.id, "@V"))
    .map((l) => ({ id: l.id, angle: angleOf.get(l.id)! }))
    .sort((a, b) => a.angle - b.angle);
  for (let from = 0; from < free.length; ) {
    // A class starts at its first line and takes the lines up to the angle tolerance after it.
    let to = from + 1;
    while (to < free.length && free[to]!.angle - free[from]!.angle <= angleTol) to++;
    for (let k = from + 1; k < to; k++) {
      const a = free[k - 1]!.id;
      const b = free[k]!.id;
      if (directions.same(a, b)) continue;
      directions.parallel(a, b);
      out.push({ kind: "parallel", refs: [a, b] });
    }
    from = to;
  }

  // ---- 7. concentric
  const centred = curves.filter((c): c is Extract<Curve, { centre: string }> => c.kind !== "line");
  // Curves whose centres are one point (or joined points) are concentric already.
  const byCentre = new Map<string, string>();
  for (const c of centred) {
    const root = joined.find(c.centre);
    const first = byCentre.get(root);
    if (first === undefined) byCentre.set(root, c.id);
    else concentric.union(first, c.id);
  }
  for (const [i, j] of closePairs(centred.map((c) => point(c.centre)!), tol)) {
    const a = centred[i]!;
    const b = centred[j]!;
    if (concentric.same(a.id, b.id)) continue;
    concentric.union(a.id, b.id);
    out.push({ kind: "concentric", refs: [a.id, b.id] });
  }

  return out;
}
