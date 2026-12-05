// The mirror step as a document value: made from the dialog's values, and put into a document together with the body records it makes (one
// per mirrored object with newBody). Small immutable edits only (the generic ones are in model/doc-edit.ts); no engine, no React.
import { splitTargets } from "../../document/kinds/body-operation.ts";
import { replaceStepBodies } from "../../document/kinds/reconcile.ts";
import type { Body, GeomRef, HalfCubeDocument, MirrorFeature } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";

export type MirrorSource = MirrorFeature["source"];

/** What the step does with its images: the protocol's field group BodyOperation as the dialog holds it. */
export interface OperationChoice {
  operation: MirrorFeature["operation"];
  /** The target bodies of a join, cut or intersect, first one first; empty for newBody. */
  targets: readonly string[];
}

/** Everything a mirror step is made from. */
export interface MirrorValues {
  id: string;
  name: string;
  source: MirrorSource;
  objects: readonly string[];
  plane: GeomRef;
  /** newBody: the ids of the bodies the images become, in the order of the objects (only the first `objects.length` are used). */
  bodyIds: readonly string[];
  choice: OperationChoice;
}

/** The step for these values; `rest` carries what the dialog does not touch (the component, `suppressed`). */
export function mirrorFeature(v: MirrorValues, rest: Partial<MirrorFeature> = {}): MirrorFeature {
  const operation =
    v.choice.operation === "newBody" ? { operation: "newBody" as const, body: v.bodyIds[0] ?? "" } : { operation: v.choice.operation, ...splitTargets(v.choice.targets) };
  return {
    component: ROOT_COMPONENT,
    ...rest,
    id: v.id,
    type: "mirror",
    name: v.name,
    source: v.source,
    objects: [...v.objects],
    plane: v.plane,
    ...operation,
  };
}

export function mirrorStep(doc: HalfCubeDocument, id: string): MirrorFeature | undefined {
  const f = findFeature(doc, id);
  return f && f.type === "mirror" ? f : undefined;
}

/** The number of new bodies a newBody step makes (one per object); 0 for the other operations. */
export function bodiesNeeded(feature: Pick<MirrorFeature, "operation" | "objects">): number {
  return feature.operation === "newBody" ? feature.objects.length : 0;
}

/**
 * The document with this step: replaced in place when the timeline has it, appended otherwise. The bodies the step makes are exactly `made`, in
 * that order (the engine gives the image of object k to body k; the editor hands each object the record of its key, kinds/mirror.ts
 * mirrorCopyKeys): records the document lists already keep their names, visibility and transparency, the run stands where the step's first
 * record stood (all of them in that component, never twice), and bodies this step made before that are no longer made leave the document with
 * the analysis references to them. Steps after it that still use such a body are not touched; the editor refuses the change before it comes to
 * that (bodyInUse).
 */
export function withMirror(doc: HalfCubeDocument, feature: MirrorFeature, made: readonly Body[]): HalfCubeDocument {
  const placed = mirrorStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
  const needed = bodiesNeeded(feature);
  if (made.length !== needed) throw new Error(`The step "${feature.id}" makes ${needed} bodies but was given ${made.length} body records.`);
  for (const b of made) if (b.createdBy !== feature.id) throw new Error(`The body record "${b.id}" is not made by the step "${feature.id}".`);
  if (feature.operation === "newBody" && needed > 0 && made[0]?.id !== feature.body) throw new Error(`The step "${feature.id}" names "${feature.body}" as its first body, not "${made[0]?.id}".`);
  // The run of this step's bodies is replaced where it stood (in the root component when it had none).
  return replaceStepBodies(placed, feature.id, made, ROOT_COMPONENT);
}
