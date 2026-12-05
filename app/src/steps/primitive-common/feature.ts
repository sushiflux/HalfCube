// The primitive step as a document value: made from the dialog's values, and put into a document together with the body record it makes.
// Small immutable edits only (the generic ones are in model/doc-edit.ts); no engine, no React.
import { pruneAnalyses } from "../../document/analysis-targets.ts";
import { splitTargets } from "../../document/kinds/body-operation.ts";
import type { Body, Feature, HalfCubeDocument, PlaneRef, Quantity } from "../../document/types.ts";
import { appendFeature, bodyOf, findFeature, replaceFeature, ROOT_COMPONENT, withBody } from "../../model/doc-edit.ts";
import { isPrimitiveFeature, type PrimitiveFeature, type PrimitiveType, type SizeField } from "./spec.ts";

/** What the step does with its result: the protocol's field group BodyOperation as the dialog holds it. */
export interface OperationChoice {
  operation: PrimitiveFeature["operation"];
  /** The target bodies of a join, cut or intersect, first one first; empty for newBody. */
  targets: readonly string[];
}

/** Everything a primitive step is made from. */
export interface PrimitiveValues {
  id: string;
  name: string;
  plane: PlaneRef;
  centerX: number;
  centerY: number;
  sizes: Readonly<Partial<Record<SizeField, Quantity>>>;
  symmetric: boolean;
  /** newBody: the id of the body this step makes. */
  bodyId: string;
  choice: OperationChoice;
}

/**
 * The step for these values. The size fields of every kind are quantities in mm; the box's `symmetric` is stored only while it is true (absent
 * means false), like `suppressed`. `rest` carries what the step has besides these values when it is an edit (its component, `suppressed`).
 */
export function primitiveFeature(type: PrimitiveType, v: PrimitiveValues, rest: Partial<Feature> = {}): PrimitiveFeature {
  const operation =
    v.choice.operation === "newBody" ? { operation: "newBody" as const, body: v.bodyId } : { operation: v.choice.operation, ...splitTargets(v.choice.targets) };
  // One object whose size fields are the kind's own; the union of the four feature types cannot be built field by field without naming each kind.
  return {
    component: ROOT_COMPONENT,
    ...rest,
    id: v.id,
    type,
    name: v.name,
    plane: v.plane,
    center: { x: v.centerX, y: v.centerY },
    ...v.sizes,
    ...(type === "box" && v.symmetric ? { symmetric: true } : {}),
    ...operation,
  } as PrimitiveFeature;
}

export function primitiveStep(doc: HalfCubeDocument, id: string): PrimitiveFeature | undefined {
  const f = findFeature(doc, id);
  return f && isPrimitiveFeature(f) ? f : undefined;
}

/**
 * The document with this step: replaced in place when the timeline has it, appended otherwise. A newBody step makes the body `made` (the
 * record is added when the document does not list it yet). A step that works on existing bodies makes none: a body this step made before
 * (an edit that turns a new body into a join, cut or intersect) leaves the document, and the analysis references to it go with it
 * (pruneAnalyses). Steps after it that still use that body are not touched; the document check names them, so the caller refuses the change.
 */
export function withPrimitive(doc: HalfCubeDocument, feature: PrimitiveFeature, made: Body | null): HalfCubeDocument {
  const placed = primitiveStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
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
