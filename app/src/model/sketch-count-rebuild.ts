// A sketch whose counts follow a formula, made again when the formula gives another number (document/sketch-counts.ts): the copies of a pattern
// and the sides of a polygon. It is done in the document, without the engine and whether or not the sketch is open; the engine solves the sketch
// at the next rebuild, from positions that already fit.
//
// A pattern changes by the very rules of editing it by hand (sketch-modify/pattern-edit.ts): a place that stays keeps its copies and their ids, so
// what refers to them (a dimension, the region of an extrusion) stays as stable as after typing another count.
//
// A polygon keeps as much as it can: the corners and sides from the first one on keep their ids, the others are added or removed at the end of the
// chain. What the user sized stays what it is: the circle through the corners, the circle the sides touch, or the length of the first edge.
import { removalRefusal, removedDimensionSlots } from "../document/expression-bindings.ts";
import { makeExpressionError, type ExpressionError } from "../document/expressions.ts";
import { registerSketchCountRebuild, type SketchCount, type SketchIdSource, type SketchRebuildResult } from "../document/sketch-counts.ts";
import { isDimension, type GeometricConstraint, type HalfCubeDocument, type SketchData } from "../document/types.ts";
import { openDraft } from "./sketch-editor.ts";
import { normalizeSketch } from "./sketch-normalize.ts";
import type { ModifyDraft } from "./sketch-modify.ts";
import patternEdit from "./sketch-modify/pattern-edit.ts";
import { Invalid } from "./sketch-shape.ts";
import { shapeNormalizers } from "./sketch-shape-registry.ts";

class InUse extends Error {}

type Point = { readonly x: number; readonly y: number };

/** The lists of a sketch whose elements name curves as what they copy or follow: they would be left with a torn outline. */
function usedElsewhere(s: SketchData, polygon: string, lines: ReadonlySet<string>): boolean {
  if ((s.patterns ?? []).some((p) => p.sources.some((id) => lines.has(id)))) return true;
  return s.constraints.some((c) => c.id !== polygon && (c.kind === "offset" || c.kind === "symmetric") && c.refs.some((id) => lines.has(id)));
}

/** The middle and radius of the polygon with `sides` sides whose first edge runs from a to b; turn: 1 counter-clockwise, -1 clockwise. */
function onEdge(a: Point, b: Point, sides: number, turn: 1 | -1): { centre: Point; radius: number } {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const height = length / (2 * Math.tan(Math.PI / sides));
  const normal = { x: (-(b.y - a.y) / length) * turn, y: ((b.x - a.x) / length) * turn };
  return { centre: { x: (a.x + b.x) / 2 + normal.x * height, y: (a.y + b.y) / 2 + normal.y * height }, radius: length / (2 * Math.sin(Math.PI / sides)) };
}

function setSides(draft: ModifyDraft, id: string, sides: number): void {
  const constraint = draft.sketch.constraints.find((c) => c.id === id) as GeometricConstraint | undefined;
  const lines = (constraint?.refs.slice(1) ?? []).map((ref) => draft.sketch.lines.find((l) => l.id === ref));
  const circle = draft.sketch.circles.find((c) => c.id === constraint?.refs[0]);
  if (!constraint || !circle || lines.length < 3 || lines.some((l) => !l)) return; // a damaged polygon: the document check names it
  const old = lines as NonNullable<(typeof lines)[number]>[];
  if (usedElsewhere(draft.sketch, id, new Set(old.map((l) => l.id)))) throw new InUse();

  const corners = old.map((l) => draft.position(l.p1));
  const [a, b] = [corners[0]!, corners[1]!];
  let centre: Point = draft.position(circle.center);
  const area = corners.reduce((sum, p, i) => sum + p.x * corners[(i + 1) % corners.length]!.y - corners[(i + 1) % corners.length]!.x * p.y, 0);
  const turn = area < 0 ? -1 : 1;
  const first = old[0]!.id;
  // What the polygon was sized by: its first edge, the circle its first side touches, or else the circle through the corners.
  const edge = draft.sketch.constraints.some((c) => isDimension(c) && c.driving && c.kind === "distance" && c.refs.length === 1 && c.refs[0] === first);
  const touching = draft.sketch.constraints.find((c) => c.kind === "tangent" && c.refs.includes(first));
  const inner = draft.sketch.circles.find((c) => c.id !== circle.id && c.center === circle.center && touching?.refs.includes(c.id));
  let radius = Math.hypot(a.x - centre.x, a.y - centre.y);
  let start = Math.atan2(a.y - centre.y, a.x - centre.x);
  if (edge) {
    ({ centre, radius } = onEdge(a, b, sides, turn));
    start = Math.atan2(a.y - centre.y, a.x - centre.x);
  } else if (inner) {
    // The middle of the first side stays in its direction, the corners move out or in.
    const middle = Math.atan2((a.y + b.y) / 2 - centre.y, (a.x + b.x) / 2 - centre.x);
    radius = inner.radius / Math.cos(Math.PI / sides);
    start = middle - (turn * Math.PI) / sides;
  }
  const at = (i: number): Point => ({ x: centre.x + radius * Math.cos(start + (turn * 2 * Math.PI * i) / sides), y: centre.y + radius * Math.sin(start + (turn * 2 * Math.PI * i) / sides) });

  // The chain first, so that removing what is left over takes nothing of the polygon along.
  const points = old.slice(0, sides).map((l) => l.p1);
  while (points.length < sides) points.push(draft.newPoint(at(points.length).x, at(points.length).y));
  const { role: _role, ...look } = old[0]!;
  const chain = points.map((p, i) => {
    const next = points[(i + 1) % sides]!;
    const kept = old[i];
    if (!kept) return draft.line(p, next, { construction: look.construction });
    if (kept.p2 !== next) draft.replace({ ...kept, p2: next });
    return kept.id;
  });
  draft.replace({ ...constraint, refs: [circle.id, ...chain] });
  draft.replace({ ...circle, radius });
  points.forEach((p, i) => draft.replace({ ...draft.position(p), ...at(i) }));
  if (edge) draft.replace({ ...draft.position(circle.center), ...centre });
  const fresh = [...chain, ...points].filter((p) => !old.some((l) => l.id === p || l.p1 === p));
  const step = draft.sketch.steps?.find((s) => s.members.includes(id));
  if (step && fresh.length > 0) draft.joinStep(step.id, fresh);
  // With the sides go the corners nothing else uses; a corner another curve ends at stays with that curve.
  const gone = old.slice(sides);
  if (gone.length > 0) draft.remove(gone.map((l) => l.id));
}

/** The element of the formula a refusal points at: the whole text, since the number it gives is what does not fit. */
const refusal = (count: SketchCount, code: "countLimit" | "countInUse" | "countTooLarge", args: Readonly<Record<string, string | number>> = {}): ExpressionError =>
  makeExpressionError(code, 0, count.expression?.length ?? 0, { value: count.value, ...args });

/** How many places the message of an Invalid names as the most ("places" of patternValues, "max" of patternTooMany). */
function errorOf(e: unknown, count: SketchCount): ExpressionError {
  if (e instanceof InUse) return refusal(count, "countInUse");
  if (!(e instanceof Invalid)) throw e;
  const params = e.params;
  const most = e.code === "patternValues" ? params?.["places"] : e.code === "patternTooMany" ? params?.["max"] : undefined;
  return most === undefined ? refusal(count, "countLimit") : refusal(count, "countTooLarge", { value: params?.["got"] ?? count.value, max: most });
}

export function rebuildCounts(doc: HalfCubeDocument, feature: string, counts: readonly SketchCount[], newId: SketchIdSource): SketchRebuildResult {
  const step = doc.timeline.find((f) => f.id === feature);
  if (step?.type !== "sketch") throw new Error(`The document has no sketch "${feature}".`);
  const source = {
    newId,
    newParameterNumber: (): number => {
      throw new Error("A changed count makes no dimension.");
    },
    getSnapshot: () => doc,
  };
  const draft = openDraft(step.sketch, source, feature);
  const before = step.sketch.constraints.filter(isDimension);
  const scalar = (c: SketchCount) => ({ value: c.value, ...(c.expression !== undefined ? { expression: c.expression } : {}) });
  for (const count of counts) {
    try {
      if (count.field === "sides") setSides(draft, count.owner, count.value);
      else {
        // Both counts of one pattern together: one alone may be over a limit that the two keep.
        const both = counts.filter((c) => c.owner === count.owner);
        if (both[0] !== count) continue;
        patternEdit.apply(draft, { pattern: count.owner, ...Object.fromEntries(both.map((c) => [c.field, scalar(c)])) });
      }
    } catch (e) {
      return { ok: false, owner: count.owner, field: count.field, error: errorOf(e, count) };
    }
    // As for a deletion by hand: a dimension other formulas name does not go away under them.
    if (removalRefusal(doc, removedDimensionSlots(feature, before, draft.sketch.constraints))) {
      return { ok: false, owner: count.owner, field: count.field, error: refusal(count, "countInUse") };
    }
  }
  return { ok: true, sketch: normalizeSketch(draft.sketch, shapeNormalizers) };
}

registerSketchCountRebuild(rebuildCounts);
