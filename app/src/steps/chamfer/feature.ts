// The chamfer step as a document value: made from the dialog's values, and put into a document. Small immutable edits only (the generic ones are
// in model/doc-edit.ts); no engine, no React. A chamfer changes its body in place and makes none, so there is no body record.
import type { BodyEdgeRef, ChamferFeature, ChamferSet, Feature, HalfCubeDocument, Quantity } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isChamferFeature, type ChamferKind } from "./spec.ts";

/**
 * One set of the dialog as numbers: the edges, the kind and the values the kind uses. A value of another kind is absent (the step stores exactly
 * the values of its kind), and `flip` is only ever true for a kind that has a first face.
 */
export interface ChamferSetDraft {
  edges: readonly BodyEdgeRef[];
  kind: ChamferKind;
  distance: Quantity;
  /** twoDistances only. */
  distance2?: Quantity;
  /** distanceAngle only. */
  angle?: Quantity;
  /** twoDistances and distanceAngle: the second face of every edge is the first. */
  flip: boolean;
}

export interface ChamferValues {
  id: string;
  name: string;
  sets: readonly ChamferSetDraft[];
}

/** The stored set of a draft: the values of its kind only, `flip` only when it is on (and means something). */
export function chamferSet(draft: ChamferSetDraft): ChamferSet {
  const two = draft.kind === "twoDistances";
  const angle = draft.kind === "distanceAngle";
  return {
    edges: draft.edges.map((e) => ({ body: e.body, edge: e.edge })),
    kind: draft.kind,
    distance: draft.distance,
    ...(two && draft.distance2 ? { distance2: draft.distance2 } : {}),
    ...(angle && draft.angle ? { angle: draft.angle } : {}),
    ...((two || angle) && draft.flip ? { flip: true } : {}),
  };
}

/** The step for these values; `rest` carries what the step has besides them when it is an edit (its component, `suppressed`). */
export function chamferFeature(v: ChamferValues, rest: Partial<Feature> = {}): ChamferFeature {
  return { component: ROOT_COMPONENT, ...rest, id: v.id, type: "chamfer", name: v.name, sets: v.sets.map(chamferSet) };
}

export function chamferStep(doc: HalfCubeDocument, id: string): ChamferFeature | undefined {
  const f = findFeature(doc, id);
  return f && isChamferFeature(f) ? f : undefined;
}

/** The document with this step: replaced in place when the timeline has it, appended otherwise. */
export function withChamfer(doc: HalfCubeDocument, feature: ChamferFeature): HalfCubeDocument {
  return chamferStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
}

/** The draft a stored set stands for: the values the kind does not use come back at their start values when the dialog switches the kind (see form.ts). */
export function draftOfSet(set: ChamferSet): ChamferSetDraft {
  return {
    edges: set.edges,
    kind: set.kind,
    distance: set.distance,
    ...(set.distance2 ? { distance2: set.distance2 } : {}),
    ...(set.angle ? { angle: set.angle } : {}),
    flip: set.flip === true,
  };
}
