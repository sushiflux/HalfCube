// The fillet step as a document value: made from the dialog's values, and put into a document. Small immutable edits only (the generic ones are in
// model/doc-edit.ts); no engine, no React. A fillet changes its body in place and makes none, so there is no body record.
import type { BodyEdgeRef, Feature, FilletFeature, FilletSet, FilletVariableRadius, HalfCubeDocument, Quantity } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isFilletFeature, type RadiusMode } from "./spec.ts";

/**
 * One set of the dialog as numbers: the edges, the radius and how it runs along the chain. `radius` is the radius of the whole chain (constant),
 * the radius at its start (linear), or the radius at both ends unless a point is given there (points).
 */
export interface FilletSetDraft {
  edges: readonly BodyEdgeRef[];
  radius: Quantity;
  /** Absent: the same radius along the whole chain. */
  variable?: FilletVariableRadius;
}

export interface FilletValues {
  id: string;
  name: string;
  sets: readonly FilletSetDraft[];
}

const same = (q: Quantity): Quantity => ({ value: q.value, unit: q.unit, ...(q.expression !== undefined ? { expression: q.expression } : {}) });

/** How a stored or drafted set runs its radius. */
export const modeOf = (set: Pick<FilletSet, "variable">): RadiusMode => set.variable?.kind ?? "constant";

/** The stored set of a draft (plain data, copied, so the draft can change without touching the document). */
export function filletSet(draft: FilletSetDraft): FilletSet {
  const v = draft.variable;
  const variable: FilletVariableRadius | undefined =
    v === undefined ? undefined : v.kind === "linear" ? { kind: "linear", end: same(v.end) } : { kind: "points", points: v.points.map((p) => ({ at: p.at, radius: same(p.radius) })) };
  return { edges: draft.edges.map((e) => ({ body: e.body, edge: e.edge })), radius: same(draft.radius), ...(variable ? { variable } : {}) };
}

/** The step for these values; `rest` carries what the step has besides them when it is an edit (its component, `suppressed`). */
export function filletFeature(v: FilletValues, rest: Partial<Feature> = {}): FilletFeature {
  return { component: ROOT_COMPONENT, ...rest, id: v.id, type: "fillet", name: v.name, sets: v.sets.map(filletSet) };
}

export function filletStep(doc: HalfCubeDocument, id: string): FilletFeature | undefined {
  const f = findFeature(doc, id);
  return f && isFilletFeature(f) ? f : undefined;
}

/** The document with this step: replaced in place when the timeline has it, appended otherwise. */
export function withFillet(doc: HalfCubeDocument, feature: FilletFeature): HalfCubeDocument {
  return filletStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
}

/** The draft a stored set stands for. */
export function draftOfSet(set: FilletSet): FilletSetDraft {
  return { edges: set.edges, radius: set.radius, ...(set.variable ? { variable: set.variable } : {}) };
}
