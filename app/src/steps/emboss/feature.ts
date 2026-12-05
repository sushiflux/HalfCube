// The emboss step as a document value: made from the dialog's values, and put into a document. Small immutable edits only (the generic ones are in
// model/doc-edit.ts); no engine, no React. An emboss makes no body of its own: it joins its raised part to, or cuts its engraving from, the body of
// its faces.
import type { BodyFaceRef, EmbossFeature, GeomRef, HalfCubeDocument, ProfileRef, Quantity } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isEmbossFeature, type EmbossMode } from "./spec.ts";

/** Everything an emboss step is made from. */
export interface EmbossValues {
  id: string;
  name: string;
  profiles: readonly ProfileRef[];
  faces: readonly BodyFaceRef[];
  depth: Quantity;
  mode: EmbossMode;
  /** Null: the regions are projected along the sketch normal. */
  direction: GeomRef | null;
}

/** The step for these values; `rest` carries what an existing step has besides them (its component, `suppressed`). */
export function embossFeature(v: EmbossValues, rest: Partial<EmbossFeature> = {}): EmbossFeature {
  return {
    component: ROOT_COMPONENT,
    ...rest,
    id: v.id,
    type: "emboss",
    name: v.name,
    profiles: v.profiles.map((p) => ({ sketch: p.sketch, region: p.region })),
    faces: v.faces.map((f) => ({ body: f.body, face: f.face })),
    depth: v.depth,
    mode: v.mode,
    ...(v.direction ? { direction: v.direction } : {}),
  };
}

export function embossStep(doc: HalfCubeDocument, id: string): EmbossFeature | undefined {
  const f = findFeature(doc, id);
  return f && isEmbossFeature(f) ? f : undefined;
}

/** The document with this step: replaced in place when the timeline has it, appended otherwise. */
export function withEmboss(doc: HalfCubeDocument, feature: EmbossFeature): HalfCubeDocument {
  return embossStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
}

export const sameFace = (a: BodyFaceRef, b: BodyFaceRef): boolean => a.body === b.body && a.face === b.face;
export const sameProfile = (a: ProfileRef, b: ProfileRef): boolean => a.sketch === b.sketch && a.region === b.region;
