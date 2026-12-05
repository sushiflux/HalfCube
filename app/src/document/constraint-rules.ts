// The rules a constraint that joins several elements (curvature, polygon) has to keep to be a constraint at all: the engine's rules
// when it reads a sketch (readConstraint in engine/src/model/document.cpp, "bad_document"), so the application refuses what the engine would refuse.
// What the solver cannot map as the sketch stands (curvature without a shared end point, at a circle) is no reading rule; the sketch editor
// words it on its own (model/constraint-check.ts).
//
// Pure functions on SketchData, tested in Node. A reference that is no element of the sketch (a fixed axis, projected geometry, an id that is
// not there) is not judged here: the engine drops what refers to projected geometry and refuses an unknown id with its own message.
import type { ElementKind } from "./element-kind.ts";
import { curveElements } from "./sketch-elements.ts";
import type { HalfCubeDocument, SketchData } from "./types.ts";

/** What a constraint breaks: a code the interface words (model/sketch-shape.ts InvalidCode of the same name) and the technical sentence. */
export interface ConstraintBreak {
  code: "curvatureNoJoint" | "curvatureSelf" | "curvatureTwoLines" | "polygonChain" | "polygonCircle";
  message: string;
}

/** The kind of every element of the sketch by id (points and curves). */
export function elementKinds(s: SketchData): ReadonlyMap<string, ElementKind> {
  const kinds = new Map<string, ElementKind>();
  for (const p of s.points) kinds.set(p.id, "point");
  for (const c of curveElements(s)) kinds.set(c.id, c.kind);
  return kinds;
}

/** The kinds the engine counts as a curve for a tangency and a curvature constraint (text is none). */
const CURVES: ReadonlySet<ElementKind> = new Set(["line", "circle", "arc", "ellipse", "ellipseArc", "spline", "conic"]);

/**
 * What is wrong with a curvature constraint as such, or null: two curves of the sketch, two different ones, not two lines (they have no
 * curvature). The first reference that is no element of the sketch ends the check (the engine decides about it).
 */
export function curvatureBreak(s: SketchData, refs: readonly string[]): ConstraintBreak | null {
  if (refs.length !== 2) return { code: "curvatureNoJoint", message: `Curvature needs two curves, got ${refs.length} references.` };
  const kinds = elementKinds(s);
  const [a, b] = [kinds.get(refs[0]!), kinds.get(refs[1]!)];
  if (a === undefined || b === undefined) return null;
  if (!CURVES.has(a) || !CURVES.has(b)) return { code: "curvatureNoJoint", message: `Curvature needs two curves (line, circle, arc, ellipse, ellipse arc, spline, conic), got ${a} ("${refs[0]}") and ${b} ("${refs[1]}").` };
  if (refs[0] === refs[1]) return { code: "curvatureSelf", message: `Curvature names "${refs[0]}" twice; it joins two curves.` };
  if (a === "line" && b === "line") return { code: "curvatureTwoLines", message: `Curvature joins two lines ("${refs[0]}" and "${refs[1]}"), which have no curvature; to make them run on in one line, use collinear.` };
  return null;
}

/**
 * What is wrong with a polygon constraint, or null: references are the circle the corners lie on, then at least three lines of the sketch in
 * chain order (each side starts where the one before it ends, the last ends where the first starts), no line twice, each corner once. The
 * circle may be one of the face's projected edges (an id the sketch does not hold is not judged), the sides are the sketch's own lines.
 */
export function polygonBreak(s: SketchData, refs: readonly string[]): ConstraintBreak | null {
  if (refs.length < 4) return { code: "polygonChain", message: `A polygon needs a circle and at least three lines, got ${refs.length} references.` };
  const first = refs[0]!;
  const firstKind = elementKinds(s).get(first);
  if (firstKind !== undefined && firstKind !== "circle") return { code: "polygonCircle", message: `A polygon needs the circle its corners lie on as reference 1, got "${first}".` };
  const sides = refs.slice(1);
  const seen = new Set<string>();
  const lines = [];
  for (const [i, id] of sides.entries()) {
    const line = s.lines.find((l) => l.id === id);
    const where = `refs[${i + 1}] ("${id}")`;
    if (!line) return { code: "polygonChain", message: `${where} is not a line of the sketch; the sides of a polygon are its own lines.` };
    if (seen.has(id)) return { code: "polygonChain", message: `${where} names a line a second time; every side of a polygon is a line of its own.` };
    seen.add(id);
    lines.push(line);
  }
  for (const [i, line] of lines.entries()) {
    const next = lines[(i + 1) % lines.length]!;
    if (line.p2 !== next.p1) {
      return {
        code: "polygonChain",
        message: `The polygon is no closed chain: refs[${i + 1}] ("${line.id}") ends at "${line.p2}", but the next side ("${next.id}") starts at "${next.p1}"; each side starts where the one before it ends, and the last one ends where the first one starts.`,
      };
    }
  }
  const corners = new Set<string>();
  for (const line of lines) {
    if (corners.has(line.p1)) return { code: "polygonChain", message: `The polygon side "${line.id}" starts at "${line.p1}", where another side starts too; a polygon passes each corner once.` };
    corners.add(line.p1);
  }
  return null;
}

/** The reading rule a constraint of the sketch breaks (null: none, or a kind that has no rule of its own). */
export function bundleBreak(s: SketchData, kind: string, refs: readonly string[]): ConstraintBreak | null {
  if (kind === "curvature") return curvatureBreak(s, refs);
  if (kind === "polygon") return polygonBreak(s, refs);
  return null;
}

/**
 * The reading rules the constraints break in the sketches of a document, with paths like the schema's messages ("document.timeline[1].sketch
 * .constraints[3] (k4, polygon) ..."). Runs on a document that matches the schema.
 */
export function bundleProblems(doc: HalfCubeDocument): string[] {
  const out: string[] = [];
  doc.timeline.forEach((feature, i) => {
    if (feature.type !== "sketch") return;
    feature.sketch.constraints.forEach((c, j) => {
      if (c.kind !== "curvature" && c.kind !== "polygon") return;
      const broken = bundleBreak(feature.sketch, c.kind, c.refs);
      if (broken) out.push(`document.timeline[${i}].sketch.constraints[${j}] (${c.id}, ${c.kind}): ${broken.message}`);
    });
  });
  return out;
}
