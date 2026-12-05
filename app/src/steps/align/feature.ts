// The align step as a document value: made from the dialog's values, and put into a document together with the body records of its copies (the
// generic edit is steps/move/feature.ts withMotion, which both steps share). No engine, no React.
import { alignWant } from "../../document/kinds/geom-ref.ts";
import type { GeomWant, StepCheck } from "../../document/kinds/types.ts";
import type { AlignFeature, Feature, GeomRef, HalfCubeDocument } from "../../document/types.ts";
import { findFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isAlignFeature } from "../move/spec.ts";

/** What an align moves onto another: a plane, an axis or a point (a sketch curve or an edge counts as an axis). */
export type AlignWant = Exclude<GeomWant, "curve">;

/** Everything an align step is made from. */
export interface AlignValues {
  id: string;
  name: string;
  objects: readonly string[];
  from: GeomRef;
  to: GeomRef;
  flip: boolean;
  copy: boolean;
}

/** The step for these values; `rest` carries what the step has besides them when it is an edit (its component, `suppressed`). */
export function alignFeature(v: AlignValues, rest: Partial<Feature> = {}): AlignFeature {
  return { component: ROOT_COMPONENT, ...rest, id: v.id, type: "align", name: v.name, objects: [...v.objects], from: v.from, to: v.to, flip: v.flip, copy: v.copy };
}

export function alignStep(doc: HalfCubeDocument, id: string): AlignFeature | undefined {
  const f = findFeature(doc, id);
  return f && isAlignFeature(f) ? f : undefined;
}

/**
 * What the reference stands for in an align: told by the kind of reference, a construction step by its type in the document. The document check's own
 * rule (alignWant), asked with the steps of the document.
 */
export function alignWantOf(doc: Pick<HalfCubeDocument, "timeline">, ref: GeomRef): AlignWant {
  const earlier = new Map(doc.timeline.map((f) => [f.id, f] as const));
  const check: StepCheck = { doc: { timeline: doc.timeline, components: [] }, path: "", built: new Set(), earlier, creatorOf: () => undefined };
  const wanted = alignWant(ref);
  const want = typeof wanted === "function" ? wanted(check) : wanted;
  // alignWant answers plane, axis or point for every reference.
  return want === "curve" ? "axis" : want;
}
