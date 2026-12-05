// The thicken step as a document value: made from the dialog's values, and put into a document together with the body record it makes. Small
// immutable edits only (the generic ones are in model/doc-edit.ts); no engine, no React.
import { pruneAnalyses } from "../../document/analysis-targets.ts";
import { splitTargets } from "../../document/kinds/body-operation.ts";
import type { Body, BodyFaceRef, Feature, HalfCubeDocument, Quantity, ThickenFeature } from "../../document/types.ts";
import { appendFeature, bodyOf, findFeature, replaceFeature, ROOT_COMPONENT, withBody } from "../../model/doc-edit.ts";
import { isThickenFeature, type ThickenSide } from "./spec.ts";

/** What the step does with its result: the protocol's field group BodyOperation as the dialog holds it. */
export interface OperationChoice {
  operation: ThickenFeature["operation"];
  /** The target bodies of a join, cut or intersect, first one first; empty for newBody. */
  targets: readonly string[];
}

/** Everything a thicken step is made from. */
export interface ThickenValues {
  id: string;
  name: string;
  faces: readonly BodyFaceRef[];
  thickness: Quantity;
  side: ThickenSide;
  /** newBody: the id of the body this step makes. */
  bodyId: string;
  choice: OperationChoice;
}

/** The step for these values; `rest` carries what the step has besides them when it is an edit (its component, `suppressed`). */
export function thickenFeature(v: ThickenValues, rest: Partial<Feature> = {}): ThickenFeature {
  const operation = v.choice.operation === "newBody" ? { operation: "newBody" as const, body: v.bodyId } : { operation: v.choice.operation, ...splitTargets(v.choice.targets) };
  return {
    component: ROOT_COMPONENT,
    ...rest,
    id: v.id,
    type: "thicken",
    name: v.name,
    faces: v.faces.map((f) => ({ body: f.body, face: f.face })),
    thickness: v.thickness,
    side: v.side,
    ...operation,
  };
}

export function thickenStep(doc: HalfCubeDocument, id: string): ThickenFeature | undefined {
  const f = findFeature(doc, id);
  return f && isThickenFeature(f) ? f : undefined;
}

/**
 * The document with this step: replaced in place when the timeline has it, appended otherwise. A newBody step makes the body `made` (the record
 * is added when the document does not list it yet). A step that works on existing bodies makes none: a body this step made before (an edit that
 * turns a new body into a join, cut or intersect) leaves the document, and the analysis references to it go with it. Steps after it that still
 * use that body are not touched; the editor refuses such a change beforehand.
 */
export function withThicken(doc: HalfCubeDocument, feature: ThickenFeature, made: Body | null): HalfCubeDocument {
  const placed = thickenStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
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
