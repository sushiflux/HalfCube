// The model limits of the protocol (owner, 2026-11-29): every length and coordinate of the model is at most
// MAX_MODEL_EXTENT_MM (500 m) in absolute value, a sketch has at most MAX_SKETCH_CONSTRAINTS constraints, dimensions and pattern equations
// and at most MAX_SKETCH_GEOMETRY points, curves (lines, circles, arcs, ellipses, elliptical arcs, splines, conics) and text outline segments. The counts are
// the engine's (checkSketchLimits in engine/src/model/document.cpp), so the app refuses what the engine would. The engine refuses anything beyond them (limit_exceeded)
// before its solver or geometry kernel runs; here the same rules are found in a document, so a file over a limit is
// refused when it is opened and an edit never sends such a sketch.
//
// The walk is tolerant: it reads whatever has the expected shape and skips the rest, so it also works on a history that
// failed the schema check (the open path asks it which limit a refused file broke).
import { MAX_MODEL_EXTENT_MM, MAX_SKETCH_CONSTRAINTS, MAX_SKETCH_GEOMETRY } from "../engine/generated/protocol.ts";
import type { LimitDetail } from "../engine/generated/protocol.ts";
import { kindRules } from "./kinds/index.ts";
import { isLengthUnit } from "./units.ts";
import type { LengthUnit } from "./types.ts";

export { MAX_MODEL_EXTENT_MM, MAX_SKETCH_CONSTRAINTS, MAX_SKETCH_GEOMETRY };

export type ModelLimit = Extract<LimitDetail["what"], "modelExtent" | "sketchConstraints" | "sketchGeometry">;

export interface LimitFinding {
  what: ModelLimit;
  /** Path of the value or list, as in the schema messages ("document.timeline[1].distance.value"). */
  path: string;
  /** What was found: mm (absolute value) for modelExtent, a count otherwise. */
  actual: number;
  allowed: number;
  /** The document schema already names this one (point coordinates, radii have their bounds there). */
  inSchema: boolean;
  /**
   * sketchConstraints: the sketch has patterns, so the count includes their equations; sketchGeometry: the sketch has curves besides lines
   * and circles (or patterns or texts), so the count is of points, curves and text outline segments. The words of the finding follow the count.
   */
  widened?: boolean;
}

/** The values of each joint kind that are distances in mm, by index (the order of Joint.values). */
const JOINT_LENGTH_VALUES: Readonly<Record<string, readonly number[]>> = { slider: [0], cylindrical: [0], pinSlot: [0], planar: [0, 1] };

/** A length in mm is within the model extent (finite and at most MAX_MODEL_EXTENT_MM in absolute value). */
export const withinModelExtent = (mm: number): boolean => Number.isFinite(mm) && Math.abs(mm) <= MAX_MODEL_EXTENT_MM;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);

function extent(out: LimitFinding[], value: unknown, path: string, inSchema: boolean): void {
  if (typeof value !== "number" || !Number.isFinite(value)) return; // the schema names non-numbers and non-finite numbers
  if (Math.abs(value) > MAX_MODEL_EXTENT_MM) out.push({ what: "modelExtent", path, actual: Math.abs(value), allowed: MAX_MODEL_EXTENT_MM, inSchema });
}

/** A quantity with unit mm is a length; angles (deg) are not limited here. */
function lengthQuantity(out: LimitFinding[], q: unknown, path: string): void {
  if (isObj(q) && q.unit === "mm") extent(out, q.value, `${path}.value`, false);
}

/**
 * The segments (codes 1, 2 and 3) of a text outline, counted while its structure holds (a broken path ends the count; the engine refuses it
 * when it reads the sketch): code 0 takes 2 numbers, 1 takes 2, 2 takes 4, 3 takes 6, and only the start (0) is not a segment.
 */
function segmentCount(path: unknown): number {
  const numbers = list(path);
  let count = 0;
  for (let i = 0; i < numbers.length; ) {
    const code = numbers[i];
    const size = code === 0 || code === 1 ? 2 : code === 2 ? 4 : code === 3 ? 6 : 0;
    if (size === 0 || i + size >= numbers.length) break;
    if (code !== 0) count++;
    i += size + 1;
  }
  return count;
}

/**
 * The equations an offset dimension stands for beyond the one every constraint counts, the engine's rule (offsetEquations in
 * engine/src/model/document.cpp): once per reference (2 per pair of source and copy), plus 2 for every copy that is a line or an arc. Why:
 * the solver gives such a pair up to 4 rows (parallel or concentric, the value, and a normal of the source at each end of the copy where the
 * chain is open or runs on smoothly); which of them it needs depends on the geometry, so the count takes the most a pair can have.
 * `ended`: the ids of the sketch's lines and arcs.
 */
function offsetEquations(constraints: readonly unknown[], ended: ReadonlySet<string>): number {
  let n = 0;
  for (const c of constraints) {
    if (!isObj(c) || c.kind !== "offset") continue;
    const refs = list(c.refs);
    if (refs.length > 1) n += refs.length - 1;
    for (let k = 1; k < refs.length; k += 2) {
      const copy = refs[k];
      if (typeof copy === "string" && ended.has(copy)) n += 2;
    }
  }
  return n;
}

/**
 * The rows a polygon and a curvature constraint stand for beyond the one every constraint counts, the engine's rule (bundleEquations in
 * engine/src/model/document.cpp): a polygon of n lines (references: its circle, then the lines) counts 2n - 1 (n corners on the circle, n - 1
 * equal sides), a curvature constraint 2 (the tangent and the curvature row).
 */
function bundleEquations(constraints: readonly unknown[]): number {
  let n = 0;
  for (const c of constraints) {
    if (!isObj(c)) continue;
    const refs = list(c.refs);
    if (c.kind === "polygon" && refs.length > 1) n += 2 * (refs.length - 1) - 2;
    if (c.kind === "curvature") n += 1;
  }
  return n;
}

/** The ids of the elements of the lists (entries without a string id are skipped). */
const idsOf = (...lists: (readonly unknown[])[]): Set<string> => new Set(lists.flatMap((l) => l.flatMap((e) => (isObj(e) && typeof e.id === "string" ? [e.id] : []))));

/** Points that each kind of source brings into a pattern (a circle only its centre), by the list the source is in. */
const SOURCE_POINTS = { lines: 2, circles: 1, arcs: 3, ellipses: 3, ellipseArcs: 5, conics: 3, texts: 2 } as const;

/**
 * The equations of the patterns: per pattern 2 for every point of its sources times its instances that are not suppressed (a source that is no
 * element counts 0; the engine refuses it when it reads the sketch).
 */
function patternEquations(sketch: Obj): number {
  const patterns = list(sketch.patterns);
  if (patterns.length === 0) return 0;
  const points = new Map<string, number>();
  const add = (items: readonly unknown[], count: (item: Obj) => number) => {
    for (const item of items) if (isObj(item) && typeof item.id === "string" && !points.has(item.id)) points.set(item.id, count(item));
  };
  add(list(sketch.points), () => 1);
  for (const [name, count] of Object.entries(SOURCE_POINTS)) add(list(sketch[name]), () => count);
  add(list(sketch.splines), (n) => list(n.poles).length);
  let equations = 0;
  for (const pattern of patterns) {
    if (!isObj(pattern)) continue;
    const sourcePoints = list(pattern.sources).reduce<number>((sum, id) => sum + (typeof id === "string" ? (points.get(id) ?? 0) : 0), 0);
    const present = list(pattern.instances).filter((i) => !(isObj(i) && i.suppressed === true)).length;
    equations += 2 * sourcePoints * present;
  }
  return equations;
}

/** Every limit the sketch breaks, with paths below `path` (e.g. "sketch" or "document.timeline[0].sketch"). */
export function sketchLimitFindings(sketch: unknown, path: string): LimitFinding[] {
  const out: LimitFinding[] = [];
  if (!isObj(sketch)) return out;
  const points = list(sketch.points);
  const lines = list(sketch.lines);
  const circles = list(sketch.circles);
  const arcs = list(sketch.arcs), ellipses = list(sketch.ellipses), ellipseArcs = list(sketch.ellipseArcs), splines = list(sketch.splines), conics = list(sketch.conics), texts = list(sketch.texts);
  const patterns = list(sketch.patterns);
  const constraints = list(sketch.constraints);
  const equations = constraints.length + offsetEquations(constraints, idsOf(lines, arcs)) + bundleEquations(constraints) + patternEquations(sketch);
  if (equations > MAX_SKETCH_CONSTRAINTS) {
    out.push({ what: "sketchConstraints", path: `${path}.constraints`, actual: equations, allowed: MAX_SKETCH_CONSTRAINTS, inSchema: false, ...(patterns.length > 0 ? { widened: true } : {}) });
  }
  const outlineSegments = texts.reduce<number>((sum, t) => sum + (isObj(t) ? list(t.contours).reduce<number>((s, c) => s + (isObj(c) ? segmentCount(c.path) : 0), 0) : 0), 0);
  const geometry = points.length + lines.length + circles.length + arcs.length + ellipses.length + ellipseArcs.length + splines.length + conics.length + outlineSegments;
  if (geometry > MAX_SKETCH_GEOMETRY) {
    const widened = arcs.length + ellipses.length + ellipseArcs.length + splines.length + conics.length + texts.length + patterns.length > 0;
    out.push({ what: "sketchGeometry", path, actual: geometry, allowed: MAX_SKETCH_GEOMETRY, inSchema: false, ...(widened ? { widened: true } : {}) });
  }
  points.forEach((p, i) => {
    if (!isObj(p)) return;
    extent(out, p.x, `${path}.points[${i}].x`, true);
    extent(out, p.y, `${path}.points[${i}].y`, true);
  });
  circles.forEach((c, i) => {
    if (isObj(c)) extent(out, c.radius, `${path}.circles[${i}].radius`, true);
  });
  constraints.forEach((c, i) => {
    if (isObj(c) && "value" in c) lengthQuantity(out, c.value, `${path}.constraints[${i}].value`);
  });
  // The values of the curve lists: knots (mm of chord length), text sizes and outline coordinates (mm in the text frame), pattern spacings.
  splines.forEach((n, i) => {
    if (isObj(n)) list(n.knots).forEach((k, j) => extent(out, k, `${path}.splines[${i}].knots[${j}]`, false));
  });
  texts.forEach((t, i) => {
    if (!isObj(t)) return;
    extent(out, t.advance, `${path}.texts[${i}].advance`, false);
    lengthQuantity(out, t.height, `${path}.texts[${i}].height`);
    list(t.contours).forEach((c, j) => {
      if (isObj(c)) list(c.path).forEach((v, k) => extent(out, v, `${path}.texts[${i}].contours[${j}].path[${k}]`, false));
    });
  });
  patterns.forEach((p, i) => {
    if (!isObj(p)) return;
    lengthQuantity(out, p.spacing1, `${path}.patterns[${i}].spacing1`);
    lengthQuantity(out, p.spacing2, `${path}.patterns[${i}].spacing2`);
  });
  return out;
}

const MAX_STEP_DEPTH = 8;

/**
 * The length limits of a step that is no sketch: every quantity in millimetres anywhere in it (a distance, a radius, a pitch, a spacing), and
 * the plain numbers its kind lists as lengths (a centre in plane coordinates). One rule for every kind, so a new kind needs no code here.
 */
function stepLimitFindings(step: Obj, path: string): LimitFinding[] {
  const out: LimitFinding[] = [];
  const visit = (node: unknown, at: string, depth: number): void => {
    if (depth > MAX_STEP_DEPTH) return;
    if (Array.isArray(node)) {
      node.forEach((n, i) => visit(n, `${at}[${i}]`, depth + 1));
      return;
    }
    if (!isObj(node)) return;
    if (node.unit === "mm") lengthQuantity(out, node, at);
    for (const [key, value] of Object.entries(node)) if (typeof value === "object" && value !== null) visit(value, `${at}.${key}`, depth + 1);
  };
  visit(step, path, 0);
  for (const plain of kindRules(String(step.type))?.plainLengths ?? []) {
    let node: unknown = step;
    for (const key of plain.split(".")) node = isObj(node) ? node[key] : undefined;
    extent(out, node, `${path}.${plain}`, false);
  }
  return out;
}

/** At most this many findings of a document are listed: a file can break a limit a million times, and the first ones say enough. */
const MAX_FINDINGS = 200;

/** The limits the document breaks, in document order, at most MAX_FINDINGS. */
export function modelLimitFindings(doc: unknown): LimitFinding[] {
  const out: LimitFinding[] = [];
  if (!isObj(doc)) return out;
  list(doc.parameters).forEach((p, i) => {
    if (isObj(p)) lengthQuantity(out, p.value, `document.parameters[${i}].value`);
  });
  for (const [i, o] of list(doc.occurrences).entries()) {
    if (out.length >= MAX_FINDINGS) break;
    if (!isObj(o)) continue;
    if (isObj(o.place) && isObj(o.place.move)) for (const axis of ["x", "y", "z"]) extent(out, o.place.move[axis], `document.occurrences[${i}].place.move.${axis}`, false);
    if (isObj(o.explode)) for (const axis of ["x", "y", "z"]) extent(out, o.explode[axis], `document.occurrences[${i}].explode.${axis}`, false);
  }
  for (const [i, c] of list(doc.components).entries()) {
    if (out.length >= MAX_FINDINGS) break;
    for (const [k, b] of list(isObj(c) ? c.bodies : undefined).entries())
      if (isObj(b) && isObj(b.explode)) for (const axis of ["x", "y", "z"]) extent(out, b.explode[axis], `document.components[${i}].bodies[${k}].explode.${axis}`, false);
  }
  for (const [i, j] of list(doc.joints).entries()) {
    if (out.length >= MAX_FINDINGS) break;
    if (!isObj(j)) continue;
    // The lengths of a joint: the offset, the move of the as-built place, and the values that are distances (VALUE_KINDS of assembly/joint-types.ts).
    extent(out, j.offset, `document.joints[${i}].offset`, false);
    if (isObj(j.asBuilt) && isObj(j.asBuilt.move)) for (const axis of ["x", "y", "z"]) extent(out, j.asBuilt.move[axis], `document.joints[${i}].asBuilt.move.${axis}`, false);
    const lengths = typeof j.kind === "string" ? (JOINT_LENGTH_VALUES[j.kind] ?? []) : [];
    const values = Array.isArray(j.values) ? j.values : [];
    for (const k of lengths) extent(out, values[k], `document.joints[${i}].values[${k}]`, false);
    // The limits and the rest position of a value that is a distance.
    const limits = Array.isArray(j.limits) ? j.limits : [];
    for (const k of lengths) {
      const l = limits[k];
      if (isObj(l)) for (const end of ["min", "max", "rest"]) extent(out, l[end], `document.joints[${i}].limits[${k}].${end}`, false);
    }
  }
  for (const [i, a] of list(doc.animations).entries()) {
    if (out.length >= MAX_FINDINGS) break;
    for (const [k, m] of list(isObj(a) ? a.moves : undefined).entries())
      if (isObj(m) && isObj(m.offset)) for (const axis of ["x", "y", "z"]) extent(out, m.offset[axis], `document.animations[${i}].moves[${k}].offset.${axis}`, false);
  }
  for (const [i, f] of list(doc.timeline).entries()) {
    if (out.length >= MAX_FINDINGS) break;
    if (!isObj(f)) continue;
    const path = `document.timeline[${i}]`;
    const found = f.type === "sketch" ? sketchLimitFindings(f.sketch, `${path}.sketch`) : typeof f.type === "string" ? stepLimitFindings(f, path) : [];
    out.push(...found.slice(0, MAX_FINDINGS));
  }
  return out.slice(0, MAX_FINDINGS);
}

/** The sentence of a finding for the document check (English, technical, like the schema's messages). */
export function limitFindingText(f: LimitFinding): string {
  switch (f.what) {
    case "modelExtent":
      return `${f.path} is ${f.actual} mm in absolute value; every length and coordinate may be at most ${f.allowed} mm (${f.allowed / 1000} m).`;
    case "sketchConstraints":
      return `${f.path} has ${f.actual} ${f.widened ? "constraints, dimensions and pattern equations" : "constraints and dimensions"}; a sketch may have at most ${f.allowed}.`;
    case "sketchGeometry":
      return `${f.path} has ${f.actual} ${f.widened ? "points, curves and text outline segments" : "points, lines and circles"}; a sketch may have at most ${f.allowed}.`;
  }
}

/** The document check's sentences for what the schema cannot say: length quantities and counts. */
export function modelLimitProblems(doc: unknown): string[] {
  return modelLimitFindings(doc)
    .filter((f) => !f.inSchema)
    .map(limitFindingText);
}

/** The document's length unit, read tolerantly (mm when it has none or an unknown one). */
export function lengthUnitOfDocument(doc: unknown): LengthUnit {
  const unit = isObj(doc) && isObj(doc.settings) ? doc.settings.lengthUnit : undefined;
  return isLengthUnit(unit) ? unit : "mm";
}
