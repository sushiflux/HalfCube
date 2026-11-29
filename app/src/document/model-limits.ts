// The model limits of the protocol (owner, 2026-11-29): every length and coordinate of the model is at most
// MAX_MODEL_EXTENT_MM (500 m) in absolute value, a sketch has at most MAX_SKETCH_CONSTRAINTS constraints and dimensions
// and at most MAX_SKETCH_GEOMETRY points, lines and circles. The engine refuses anything beyond them (limit_exceeded)
// before its solver or geometry kernel runs; here the same rules are found in a document, so a file over a limit is
// refused when it is opened and an edit never sends such a sketch.
//
// The walk is tolerant: it reads whatever has the expected shape and skips the rest, so it also works on a history that
// failed the schema check (the open path asks it which limit a refused file broke).
import { MAX_MODEL_EXTENT_MM, MAX_SKETCH_CONSTRAINTS, MAX_SKETCH_GEOMETRY } from "../engine/generated/protocol.ts";
import type { LimitDetail } from "../engine/generated/protocol.ts";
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
}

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

/** Every limit the sketch breaks, with paths below `path` (e.g. "sketch" or "document.timeline[0].sketch"). */
export function sketchLimitFindings(sketch: unknown, path: string): LimitFinding[] {
  const out: LimitFinding[] = [];
  if (!isObj(sketch)) return out;
  const points = list(sketch.points);
  const lines = list(sketch.lines);
  const circles = list(sketch.circles);
  const constraints = list(sketch.constraints);
  if (constraints.length > MAX_SKETCH_CONSTRAINTS) {
    out.push({ what: "sketchConstraints", path: `${path}.constraints`, actual: constraints.length, allowed: MAX_SKETCH_CONSTRAINTS, inSchema: false });
  }
  const geometry = points.length + lines.length + circles.length;
  if (geometry > MAX_SKETCH_GEOMETRY) out.push({ what: "sketchGeometry", path, actual: geometry, allowed: MAX_SKETCH_GEOMETRY, inSchema: false });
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
  return out;
}

/** Every limit the document breaks, in document order. */
export function modelLimitFindings(doc: unknown): LimitFinding[] {
  const out: LimitFinding[] = [];
  if (!isObj(doc)) return out;
  list(doc.parameters).forEach((p, i) => {
    if (isObj(p)) lengthQuantity(out, p.value, `document.parameters[${i}].value`);
  });
  list(doc.timeline).forEach((f, i) => {
    if (!isObj(f)) return;
    const path = `document.timeline[${i}]`;
    if (f.type === "sketch") out.push(...sketchLimitFindings(f.sketch, `${path}.sketch`));
    else if (f.type === "extrude") lengthQuantity(out, f.distance, `${path}.distance`);
  });
  return out;
}

/** The sentence of a finding for the document check (English, technical, like the schema's messages). */
export function limitFindingText(f: LimitFinding): string {
  switch (f.what) {
    case "modelExtent":
      return `${f.path} is ${f.actual} mm in absolute value; every length and coordinate may be at most ${f.allowed} mm (${f.allowed / 1000} m).`;
    case "sketchConstraints":
      return `${f.path} has ${f.actual} constraints and dimensions; a sketch may have at most ${f.allowed}.`;
    case "sketchGeometry":
      return `${f.path} has ${f.actual} points, lines and circles; a sketch may have at most ${f.allowed}.`;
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
