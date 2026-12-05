// The draft step as a document value: made from the dialog's values, and put into a document. A draft makes no body (the body keeps its id and is changed
// in place), so there are no body records here. Small immutable edits only (the generic ones are in model/doc-edit.ts); no engine, no React.
import type { BodyFaceRef, DraftFeature, Feature, GeomRef, HalfCubeDocument, Quantity } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isDraftFeature } from "./spec.ts";

/**
 * Everything a draft step is made from. `pull` null is the pull direction that follows the neutral plane: the step then stores the neutral plane's
 * reference as its pull direction too (a plane is its normal), which is what a plane-first workflow means.
 */
export interface DraftValues {
  id: string;
  name: string;
  faces: readonly BodyFaceRef[];
  neutral: GeomRef;
  pull: GeomRef | null;
  angle: Quantity;
  /** The angle of the other side of the neutral plane; null: the draft is one-sided. */
  angle2: Quantity | null;
  /** The pull direction reversed. */
  flip: boolean;
}

const same = (q: Quantity): Quantity => ({ value: q.value, unit: q.unit, ...(q.expression !== undefined ? { expression: q.expression } : {}) });

/** The step for these values; `rest` carries what the step has besides them when it is an edit (its component, `suppressed`). */
export function draftFeature(v: DraftValues, rest: Partial<Feature> = {}): DraftFeature {
  return {
    component: ROOT_COMPONENT,
    ...rest,
    id: v.id,
    type: "draft",
    name: v.name,
    faces: v.faces.map((f) => ({ body: f.body, face: f.face })),
    pull: v.pull ?? v.neutral,
    angle: same(v.angle),
    neutral: v.neutral,
    ...(v.angle2 ? { twoSided: { angle2: same(v.angle2) } } : {}),
    ...(v.flip ? { flip: true } : {}),
  };
}

export function draftStep(doc: HalfCubeDocument, id: string): DraftFeature | undefined {
  const f = findFeature(doc, id);
  return f && isDraftFeature(f) ? f : undefined;
}

/** The document with this step: replaced in place when the timeline has it, appended otherwise. */
export function withDraft(doc: HalfCubeDocument, feature: DraftFeature): HalfCubeDocument {
  return draftStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
}

/** Two references are the same thing (they are plain data, so the text of one is the text of the other). */
export const sameGeomRef = (a: GeomRef | null | undefined, b: GeomRef | null | undefined): boolean => {
  if (!a || !b) return !a && !b;
  return a === b || JSON.stringify(a) === JSON.stringify(b);
};
