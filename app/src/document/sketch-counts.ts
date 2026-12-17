// The counts of a sketch that follow a formula: the places of a pattern and the sides of a polygon. Unlike a length, a new count is more than a
// number to write down: copies or sides have to be made or taken away. That work is the sketch's (model/sketch-count-rebuild.ts, with the same
// rules as editing the pattern by hand); the document layer only knows which count changed and asks for the sketch it gives. The model layer
// registers the function here, because the document layer imports nothing of it.
import type { CountRange, ExpressionError } from "./expressions.ts";
import { MAX_PATTERN_INSTANCES } from "../engine/generated/protocol.ts";
import type { HalfCubeDocument, IdKind, SketchData, SketchPattern } from "./types.ts";

/** The places one direction of a sketch pattern may have when a formula gives them. 1: no copy, only the sources stand there. */
export const SKETCH_PATTERN_COUNT: CountRange = { min: 1, max: MAX_PATTERN_INSTANCES };
/** The sides a polygon may have (model/arc-math.ts MIN_POLYGON_SIDES and MAX_POLYGON_SIDES are these). */
export const POLYGON_SIDES: CountRange = { min: 3, max: 100 };

export type SketchCountField = "count1" | "count2" | "sides";

/** One count of a sketch: of a pattern (owner: its id) or of a polygon (owner: the id of its constraint). */
export interface SketchCount {
  readonly owner: string;
  readonly field: SketchCountField;
  readonly value: number;
  readonly expression?: string;
}

/** The counts of a sketch, patterns first. Only a rectangular pattern has a second one. */
export function sketchCounts(sketch: Pick<SketchData, "patterns" | "constraints">): SketchCount[] {
  const out: SketchCount[] = [];
  for (const p of sketch.patterns ?? []) {
    out.push({ owner: p.id, field: "count1", value: p.count1, ...(p.count1Expression !== undefined ? { expression: p.count1Expression } : {}) });
    if (p.kind === "rectangular") out.push({ owner: p.id, field: "count2", value: p.count2 ?? 1, ...(p.count2Expression !== undefined ? { expression: p.count2Expression } : {}) });
  }
  for (const c of sketch.constraints) {
    if (c.kind !== "polygon") continue;
    const { sidesExpression } = c;
    out.push({ owner: c.id, field: "sides", value: c.refs.length - 1, ...(sidesExpression !== undefined ? { expression: sidesExpression } : {}) });
  }
  return out;
}

/** The sketch with another text for the formula of a count (a renamed parameter); the count itself stays. */
export function withCountExpression(sketch: SketchData, owner: string, field: SketchCountField, expression: string): SketchData {
  if (field === "sides") return { ...sketch, constraints: sketch.constraints.map((c) => (c.id === owner ? { ...c, sidesExpression: expression } : c)) as SketchData["constraints"] };
  return { ...sketch, patterns: (sketch.patterns ?? []).map((p): SketchPattern => (p.id === owner ? { ...p, [`${field}Expression`]: expression } : p)) };
}

/** Where the ids of new elements come from: the store's counter, or the document's own when there is no store. */
export type SketchIdSource = (kind: IdKind) => string;

export type SketchRebuildResult = { readonly ok: true; readonly sketch: SketchData } | { readonly ok: false; readonly owner: string; readonly field: SketchCountField; readonly error: ExpressionError };

/** Makes the sketch of the step `feature` with these counts (each differs from the one it has). Never throws for a count that is not possible. */
export type SketchCountRebuild = (doc: HalfCubeDocument, feature: string, counts: readonly SketchCount[], newId: SketchIdSource) => SketchRebuildResult;

let registered: SketchCountRebuild | null = null;

export function registerSketchCountRebuild(rebuild: SketchCountRebuild): void {
  registered = rebuild;
}

export function rebuildSketchCounts(...args: Parameters<SketchCountRebuild>): SketchRebuildResult {
  if (!registered) throw new Error("No sketch rebuild is registered (model/sketch-count-rebuild.ts was not loaded).");
  return registered(...args);
}
