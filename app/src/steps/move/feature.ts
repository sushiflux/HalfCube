// The move step as a document value: made from the dialog's values, and put into a document together with the body records of its copies. Small
// immutable edits only (the generic ones are in model/doc-edit.ts); no engine, no React. The align step puts itself into the document with the same
// withMotion.
import { replaceStepBodies } from "../../document/kinds/reconcile.ts";
import type { AlignFeature, Body, Feature, HalfCubeDocument, MoveFeature } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isMoveFeature, type MoveTransform } from "./spec.ts";

/** The two steps that move whole bodies. */
export type MotionStep = MoveFeature | AlignFeature;

/** Everything a move step is made from. */
export interface MoveValues {
  id: string;
  name: string;
  objects: readonly string[];
  transform: MoveTransform;
  copy: boolean;
}

/** The step for these values; `rest` carries what the step has besides them when it is an edit (its component, `suppressed`). */
export function moveFeature(v: MoveValues, rest: Partial<Feature> = {}): MoveFeature {
  return { component: ROOT_COMPONENT, ...rest, id: v.id, type: "move", name: v.name, objects: [...v.objects], transform: v.transform, copy: v.copy };
}

export function moveStep(doc: HalfCubeDocument, id: string): MoveFeature | undefined {
  const f = findFeature(doc, id);
  return f && isMoveFeature(f) ? f : undefined;
}

/** The number of bodies the step makes: one copy per object with copy, none without. */
export function bodiesNeeded(feature: Pick<MotionStep, "copy" | "objects">): number {
  return feature.copy ? feature.objects.length : 0;
}

/**
 * The document with this step: replaced in place when the timeline has it, appended otherwise. The bodies it makes are exactly `made`, in the order of
 * the objects (the engine gives the copy of object k to body k): records the document lists already keep their names, visibility and transparency,
 * the run stands where the step's first record stood (all of them in one component, never twice), and bodies this step made before that are no
 * longer made leave the document with the analysis references to them. Steps after it that still use such a body are not touched; the editor
 * refuses the change before it comes to that (bodyInUse).
 */
export function withMotion<F extends MotionStep>(doc: HalfCubeDocument, feature: F, made: readonly Body[]): HalfCubeDocument {
  const placed = findFeature(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
  const needed = bodiesNeeded(feature);
  if (made.length !== needed) throw new Error(`The step "${feature.id}" makes ${needed} bodies but was given ${made.length} body records.`);
  for (const b of made) if (b.createdBy !== feature.id) throw new Error(`The body record "${b.id}" is not made by the step "${feature.id}".`);
  return replaceStepBodies(placed, feature.id, made, ROOT_COMPONENT);
}
