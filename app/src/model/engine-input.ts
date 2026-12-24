// What the engine is sent of a document: the numbers, never the formulas. A value with a formula carries its text next to the value
// ({ value: 25, unit: "mm", expression: "d0 / 4" }); the application calculates and the engine reads only the number (the protocol
// says so for every `expression`). Taking the text out of what goes to the engine means a changed formula whose result is the same
// is the same work for the engine (its step cache is keyed by what it is sent), and an engine that predates the field still reads the
// document. The stored document, the file and everything the application shows keep the formulas.
//
// The components are taken out as well (document/components.ts, withoutComponents): the engine gets one component with every body, in the order of the steps and
// of the places, so a step hands its results to the same bodies whatever components they lie in, and sorting things into components or placing a component
// several times (document/occurrences.ts) is no new input.
//
// The same holds for what only a formula can make: the formula texts of counts, parameters that are plain numbers (no step reads a parameter), and
// counts of 1. A count that follows a formula may reach 1, and the engine takes no pattern without a copy, so withoutSingleCounts says the same
// places in the form the engine reads.
//
// The other thing done on the way: the copies of every pattern are laid at their images again (layPatternCopies). A formula can change the
// numbers of a pattern (spacing, direction, angle) without the document's points moving, and the engine solves from the points it is sent.
import type { CommandInput } from "../engine/client.ts";
import { withoutComponents } from "../document/components.ts";
import { copiesNothing } from "../document/kinds/pattern.ts";
import type { Feature, HalfCubeDocument, PatternFeature, SketchConstraint, SketchData, SketchPattern } from "../document/types.ts";
import { layPatternCopies } from "./sketch-relations.ts";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The same data without the formula of any quantity (an object with a number `value` and a text `expression`). A parameter's own
 * text (its `value` is an object) stays: the engine has always read it. Unchanged parts keep their identity, so a document without
 * formulas comes back as the very same object and costs one walk.
 */
export function withoutFormulas<T>(data: T): T {
  if (Array.isArray(data)) {
    let changed = false;
    const out = data.map((item: unknown) => {
      const next = withoutFormulas(item);
      if (next !== item) changed = true;
      return next;
    });
    return (changed ? out : data) as T;
  }
  if (!isRecord(data)) return data;
  const dropping = typeof data["value"] === "number" && typeof data["expression"] === "string";
  let changed = dropping;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(data)) {
    if (dropping && key === "expression") continue;
    const next = withoutFormulas(item);
    if (next !== item) changed = true;
    out[key] = next;
  }
  return (changed ? out : data) as T;
}

/** A pattern of a sketch without the formulas of its counts, and without a second direction that has one row. */
function plainPattern(p: SketchPattern): SketchPattern {
  if (p.count1Expression === undefined && p.count2Expression === undefined) return p;
  const { count1Expression: _one, count2Expression: _two, count2, direction2, spacing2, ...rest } = p;
  return count2 !== undefined && count2 > 1 ? { ...rest, count2, ...(direction2 ? { direction2 } : {}), ...(spacing2 ? { spacing2 } : {}) } : rest;
}

/** The sketch without the formulas of its counts; a pattern that has no place but that of its sources is left out (it copies nothing). */
export function withoutCountFormulas(sketch: SketchData): SketchData {
  const single = (p: SketchPattern): boolean => p.count1 * (p.count2 ?? 1) < 2;
  let out = sketch;
  if (sketch.patterns?.some((p) => single(p) || p.count1Expression !== undefined || p.count2Expression !== undefined)) {
    const patterns = sketch.patterns.filter((p) => !single(p)).map(plainPattern);
    const { patterns: _all, ...rest } = sketch;
    const gone = new Set(sketch.patterns.filter(single).map((p) => p.id));
    out = { ...rest, ...(patterns.length > 0 ? { patterns } : {}) };
    if (gone.size > 0 && out.steps) out = { ...out, steps: out.steps.map((s) => ({ ...s, members: s.members.filter((m) => !gone.has(m)) })).filter((s) => s.members.length > 0) };
  }
  if (!out.constraints.some((c) => "sidesExpression" in c)) return out;
  const plain = (c: SketchConstraint): SketchConstraint => {
    if (!("sidesExpression" in c)) return c;
    const { sidesExpression: _sides, ...rest } = c;
    return rest;
  };
  return { ...out, constraints: out.constraints.map(plain) };
}

/**
 * A pattern step with a count of 1 in the form the engine takes; the names of the copies (engine: slotWord) are the same in both forms, so faces
 * and edges later steps refer to keep their names when the count passes through 1.
 *   - one row (count2 = 1): the pattern without a second direction;
 *   - one column (count1 = 1, count2 above 1): two columns, every place of the second one left out;
 *   - the place of the source only: the step switched off. It stands for a new body it does not make, so the engine's check finds one (ghost).
 */
function enginePattern(f: PatternFeature): { feature: PatternFeature; ghost?: string } {
  if (copiesNothing(f)) {
    const { direction2: _d, count2: _c, spacing2: _s, skipped: _p, ...rest } = f;
    return { feature: { ...rest, count1: { value: 2 }, suppressed: true }, ...(f.operation === "newBody" ? { ghost: f.body } : {}) };
  }
  if (f.count2?.value === 1) {
    const { direction2: _d, count2: _c, spacing2: _s, ...rest } = f;
    return { feature: rest };
  }
  if (f.count1.value === 1) {
    const rows = f.count2?.value ?? 1;
    return { feature: { ...f, count1: { value: 2 }, skipped: [...(f.skipped ?? []), ...Array.from({ length: rows }, (_, j) => ({ index1: 1, ...(j > 0 ? { index2: j } : {}) }))] } };
  }
  return { feature: f };
}

/** The document as the engine can check it: without number parameters and the formulas of counts, its patterns without counts of 1. */
export function withoutSingleCounts(doc: HalfCubeDocument): HalfCubeDocument {
  const ghosts: { id: string; step: string }[] = [];
  let changed = false;
  const timeline = doc.timeline.map((f): Feature => {
    if (f.type === "sketch") {
      const sketch = withoutCountFormulas(f.sketch);
      if (sketch === f.sketch) return f;
      changed = true;
      return { ...f, sketch };
    }
    if (f.type !== "pattern") return f;
    const { feature, ghost } = enginePattern(f);
    if (feature !== f) changed = true;
    if (ghost !== undefined) ghosts.push({ id: ghost, step: f.id });
    return feature;
  });
  const parameters = doc.parameters.filter((p) => p.value.unit !== "number");
  if (!changed && parameters.length === doc.parameters.length) return doc;
  const [first, ...more] = doc.components;
  const components = ghosts.length > 0 && first ? [{ ...first, bodies: [...first.bodies, ...ghosts.map((g) => ({ id: g.id, name: g.id, createdBy: g.step, visible: false }))] }, ...more] : doc.components;
  return { ...doc, parameters, timeline, components };
}

/** The document with the copies of the patterns of its sketches laid at their images; the same object when nothing has to move. */
function withLaidPatterns(doc: HalfCubeDocument): HalfCubeDocument {
  let changed = false;
  const timeline = doc.timeline.map((f) => {
    if (f.type !== "sketch") return f;
    const sketch: SketchData = layPatternCopies(f.sketch);
    if (sketch === f.sketch) return f;
    changed = true;
    return { ...f, sketch };
  });
  return changed ? { ...doc, timeline } : doc;
}

/**
 * The command as the engine gets it: a document with its bodies in one component, documents and sketches without their formulas and with the copies of their
 * patterns where the patterns' numbers put them, the others as they are.
 */
export function forEngine<C extends CommandInput>(command: C): C {
  // model.maxValue builds steps of the document the shown answer was built for, and the engine finds the steps before in its cache by what
  // model.sync sent: it has to get the very same cleaned document, or no cache key matches and the search finds nothing cached.
  if (command.type === "model.sync" || command.type === "model.maxValue") return { ...command, document: withoutFormulas(withoutSingleCounts(withLaidPatterns(withoutComponents(command.document)))) };
  // sketch.curveOps describes the geometry of a sketch like sketch.solve does: the same numbers, the same copies of patterns.
  if (command.type === "sketch.solve" || command.type === "sketch.curveOps") return { ...command, sketch: withoutFormulas(withoutCountFormulas(layPatternCopies(command.sketch))) };
  return command;
}
