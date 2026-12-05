// What kind of element a sketch id stands for, read from its kind letter (document/types.ts, IdKind). One table for every place that has
// to tell a point from an arc from a constraint by its id alone (texts, reference tools, deletion), so a new kind letter is added here and
// nowhere else. Fixed references (@origin, @axisU, @axisV) and projected geometry (@edge:, @vertex:, @center:) start with "@" and have no
// kind letter: they answer null and the caller names them by what they are.
import { isReservedId } from "./types.ts";

export type ElementKind =
  | "point"
  | "line"
  | "circle"
  | "arc"
  | "ellipse"
  | "ellipseArc"
  | "spline"
  | "conic"
  | "text"
  | "pattern"
  | "constraint"
  | "dimension"
  | "step";

/** The kind letter of each element kind (the first letter of its ids). "step" is a timeline step (f), not a sketch step (s). */
export const ELEMENT_LETTERS: Readonly<Record<ElementKind, string>> = {
  point: "p",
  line: "l",
  circle: "c",
  arc: "r",
  ellipse: "e",
  ellipseArc: "u",
  spline: "n",
  conic: "o",
  text: "t",
  pattern: "m",
  constraint: "k",
  dimension: "d",
  step: "f",
};

const BY_LETTER: ReadonlyMap<string, ElementKind> = new Map((Object.entries(ELEMENT_LETTERS) as [ElementKind, string][]).map(([kind, letter]) => [letter, kind]));

/** The kind of the element an id stands for, or null for a fixed reference, projected geometry and ids of other kinds (sketch steps, bodies ...). */
export function elementKindOfId(id: string): ElementKind | null {
  if (id === "" || isReservedId(id)) return null;
  return BY_LETTER.get(id[0]!) ?? null;
}

/**
 * The sketch element a curve id of a region (Region.outer, Region.holes) belongs to: an outline of a text is "<text id>.<k>" and has the
 * state of its text ("t1.0" -> "t1"); every other id (also fixed and projected ones, which start with "@") stays as it is. The same
 * rule as `elementOf` in engine/src/model/profiles.cpp.
 */
export function elementIdOfCurve(curveId: string): string {
  if (isReservedId(curveId)) return curveId;
  const dot = curveId.indexOf(".");
  return dot < 0 ? curveId : curveId.slice(0, dot);
}

/** The kinds that are curves of a sketch (something a point can lie on, a constraint can name as a curve). Text and patterns are not. */
export const CURVE_KINDS: readonly ElementKind[] = ["line", "circle", "arc", "ellipse", "ellipseArc", "spline", "conic"];
export const isCurveKind = (kind: ElementKind | null): boolean => kind !== null && CURVE_KINDS.includes(kind);
