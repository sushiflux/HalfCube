// The sweep step as a document value: made from the dialog's values, and put into a document together with the body record it makes.
// Small immutable edits only (the generic ones are in model/doc-edit.ts); no engine, no React.
import { pruneAnalyses } from "../../document/analysis-targets.ts";
import { splitTargets } from "../../document/kinds/body-operation.ts";
import type { Body, Feature, GeomRef, HalfCubeDocument, ProfileRef, Quantity, Scalar, SweepFeature } from "../../document/types.ts";
import { appendFeature, bodyOf, findFeature, replaceFeature, ROOT_COMPONENT, withBody } from "../../model/doc-edit.ts";

export type SweepOrientation = SweepFeature["orientation"];

/** What the step does with its result: the protocol's field group BodyOperation as the dialog holds it. */
export interface OperationChoice {
  operation: SweepFeature["operation"];
  /** The target bodies of a join, cut or intersect, first one first; empty for newBody. */
  targets: readonly string[];
}

/** Everything a sweep step is made from. */
export interface SweepValues {
  id: string;
  name: string;
  profiles: readonly ProfileRef[];
  /** The path chain in order: curves of sketches and edges of bodies. */
  path: readonly GeomRef[];
  orientation: SweepOrientation;
  /** Null: the profile does not turn about the path (stored as absent). */
  twist: Quantity | null;
  /** Null: the profile keeps its size along the path (stored as absent). */
  scale: Scalar | null;
  /** newBody: the id of the body this step makes. */
  bodyId: string;
  choice: OperationChoice;
}

/**
 * The step for these values. A twist and a scale are stored only when they are set (the protocol reads absent as 0 and 1), `rest` carries what
 * the step has besides these values when it is an edit (its component, `suppressed`).
 */
export function sweepFeature(v: SweepValues, rest: Partial<Feature> = {}): SweepFeature {
  const operation =
    v.choice.operation === "newBody" ? { operation: "newBody" as const, body: v.bodyId } : { operation: v.choice.operation, ...splitTargets(v.choice.targets) };
  return {
    component: ROOT_COMPONENT,
    ...rest,
    id: v.id,
    type: "sweep",
    name: v.name,
    profiles: v.profiles.map((p) => ({ sketch: p.sketch, region: p.region })),
    path: [...v.path],
    orientation: v.orientation,
    ...(v.twist ? { twist: v.twist } : {}),
    ...(v.scale ? { scale: v.scale } : {}),
    ...operation,
  };
}

export function sweepStep(doc: HalfCubeDocument, id: string): SweepFeature | undefined {
  const f = findFeature(doc, id);
  return f && f.type === "sweep" ? f : undefined;
}

/**
 * The document with this step: replaced in place when the timeline has it, appended otherwise. A newBody step makes the body `made` (the
 * record is added when the document does not list it yet). A step that works on existing bodies makes none: a body this step made before
 * (an edit that turns a new body into a join, cut or intersect) leaves the document, and the analysis references to it go with it. Steps
 * after it that still use that body are not touched; the editor refuses the change before it comes to that (bodyInUse).
 */
export function withSweep(doc: HalfCubeDocument, feature: SweepFeature, made: Body | null): HalfCubeDocument {
  const placed = sweepStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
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
