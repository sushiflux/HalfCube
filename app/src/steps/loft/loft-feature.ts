// The loft step as a document value: made from the dialog's values, and put into a document together with the body record it makes. Small
// immutable edits only (the generic ones are in model/doc-edit.ts); no engine, no React.
import { pruneAnalyses } from "../../document/analysis-targets.ts";
import { splitTargets } from "../../document/kinds/body-operation.ts";
import type { Body, Feature, GeomRef, HalfCubeDocument, LoftFeature } from "../../document/types.ts";
import { appendFeature, bodyOf, findFeature, replaceFeature, ROOT_COMPONENT, withBody } from "../../model/doc-edit.ts";

export type LoftGuide = LoftFeature["guide"];
/** One section of a loft: a closed area of a sketch (with the start point the user set), or a point. */
export type LoftSection = LoftFeature["sections"][number];

/** The most rails a loft follows (the engine's kMaxRails: one or two rails are measured to stay within 0.01 mm of the loft). */
export const LOFT_MAX_RAILS = 2;

/** What the step does with its result: the protocol's field group BodyOperation as the dialog holds it. */
export interface OperationChoice {
  operation: LoftFeature["operation"];
  /** The target bodies of a join, cut or intersect, first one first; empty for newBody. */
  targets: readonly string[];
}

/** Everything a loft step is made from. */
export interface LoftValues {
  id: string;
  name: string;
  /** The sections in order: a closed area of a sketch, or a point as the first or the last one; each area with its start point if the user set one. */
  sections: readonly LoftSection[];
  ruled: boolean;
  closed: boolean;
  guide: LoftGuide;
  /** guide rails: the rails, each a chain in order. Ignored for the other guides. */
  rails: readonly (readonly GeomRef[])[];
  /** guide centreLine: the chain the sections follow. Ignored for the other guides. */
  centreLine: readonly GeomRef[];
  /** newBody: the id of the body this step makes. */
  bodyId: string;
  choice: OperationChoice;
}

/** A section as the step stores it: exactly the fields it has, nothing empty. */
function storedSection(s: LoftSection): LoftSection {
  if (s.point) return { point: s.point };
  return { ...(s.profile ? { profile: { sketch: s.profile.sketch, region: s.profile.region } } : {}), ...(s.start ? { start: s.start } : {}) };
}

/**
 * The step for these values. The rails are stored only with the guide "rails" and the centre line only with the guide "centreLine" (the
 * protocol allows them there and nowhere else); `rest` carries what the step has besides these values when it is an edit (its component,
 * `suppressed`).
 */
export function loftFeature(v: LoftValues, rest: Partial<Feature> = {}): LoftFeature {
  const operation =
    v.choice.operation === "newBody" ? { operation: "newBody" as const, body: v.bodyId } : { operation: v.choice.operation, ...splitTargets(v.choice.targets) };
  return {
    component: ROOT_COMPONENT,
    ...rest,
    id: v.id,
    type: "loft",
    name: v.name,
    sections: v.sections.map(storedSection),
    ruled: v.ruled,
    closed: v.closed,
    guide: v.guide,
    ...(v.guide === "rails" ? { rails: v.rails.map((curves) => ({ curves: [...curves] })) } : {}),
    ...(v.guide === "centreLine" ? { centreLine: [...v.centreLine] } : {}),
    ...operation,
  };
}

export function loftStep(doc: HalfCubeDocument, id: string): LoftFeature | undefined {
  const f = findFeature(doc, id);
  return f && f.type === "loft" ? f : undefined;
}

/** The sketches whose areas the sections use, each once, in the order of the sections. */
export function sectionSketches(sections: readonly LoftSection[]): string[] {
  return [...new Set(sections.flatMap((s) => (s.profile ? [s.profile.sketch] : [])))];
}

/**
 * The document with this step: replaced in place when the timeline has it, appended otherwise. A newBody step makes the body `made` (the
 * record is added when the document does not list it yet). A step that works on existing bodies makes none: a body this step made before
 * (an edit that turns a new body into a join, cut or intersect) leaves the document, and the analysis references to it go with it. Steps
 * after it that still use that body are not touched; the editor refuses the change before it comes to that (bodyInUse).
 */
export function withLoft(doc: HalfCubeDocument, feature: LoftFeature, made: Body | null): HalfCubeDocument {
  const placed = loftStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
  if (feature.operation === "newBody") {
    if (!made || made.id !== feature.body || made.createdBy !== feature.id) {
      throw new Error(`The step "${feature.id}" makes the body "${feature.body}" but was given ${made ? `the body "${made.id}" of "${made.createdBy}"` : "no body record"}.`);
    }
    return bodyOf(placed, made.id) ? placed : withBody(placed, made);
  }
  if (!placed.components.some((c) => c.bodies.some((b) => b.createdBy === feature.id))) return placed;
  const without = { ...placed, components: placed.components.map((c) => ({ ...c, bodies: c.bodies.filter((b) => b.createdBy !== feature.id) })) };
  return pruneAnalyses(without).doc;
}
