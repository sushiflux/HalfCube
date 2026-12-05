// The thread step as a document value: made from the dialog's values, and put into a document. Small immutable edits only (the generic ones are
// in model/doc-edit.ts); no engine, no React. A cosmetic thread makes no body and changes none: it records a thread on a cylindrical face. A
// modelled one cuts its groove into the body of the face.
import type { BodyFaceRef, HalfCubeDocument, Quantity, ThreadFeature } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";

/** Where the thread lies on its face: over the whole face, or a length from an offset at one end. */
export type ThreadExtent = { full: true } | { full: false; length: Quantity; offset?: Quantity; reversed?: boolean };

/** Everything a thread step is made from. */
export interface ThreadValues {
  id: string;
  name: string;
  face: BodyFaceRef;
  standard: string;
  size: string;
  pitch: Quantity;
  fit: string;
  /** The nominal (major) diameter of the size (stored so the thread does not change when the tables do). */
  diameter?: Quantity;
  internal: boolean;
  extent: ThreadExtent;
  /** The groove is cut into the body; absent: what `rest` says (a new step is cosmetic). */
  modelled?: boolean;
}

/** The step for these values; `rest` carries what an existing step has besides them (its component, `suppressed`). */
export function threadFeature(v: ThreadValues, rest: Partial<ThreadFeature> = {}): ThreadFeature {
  const e = v.extent;
  return {
    component: ROOT_COMPONENT,
    ...rest,
    id: v.id,
    type: "thread",
    name: v.name,
    face: { body: v.face.body, face: v.face.face },
    standard: v.standard,
    size: v.size,
    pitch: v.pitch,
    fit: v.fit,
    full: e.full,
    // An offset of 0 is the default and not stored; reversed is stored only while true.
    ...(e.full ? {} : { length: e.length, ...(e.offset && e.offset.value !== 0 ? { offset: e.offset } : {}), ...(e.reversed ? { reversed: true as const } : {}) }),
    ...(v.diameter ? { diameter: v.diameter } : {}),
    // Without a word from the values a new thread is cosmetic and an existing step keeps what it is.
    modelled: v.modelled ?? rest.modelled === true,
    internal: v.internal,
  };
}

export function threadStep(doc: HalfCubeDocument, id: string): ThreadFeature | undefined {
  const f = findFeature(doc, id);
  return f && f.type === "thread" ? f : undefined;
}

/** The document with this step: replaced in place when the timeline has it, appended otherwise. */
export function withThread(doc: HalfCubeDocument, feature: ThreadFeature): HalfCubeDocument {
  return threadStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
}
