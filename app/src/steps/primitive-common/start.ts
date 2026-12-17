// How a primitive step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take
// what they need from the model (its document, the engine side, the default names) as a host, so no model class holds primitive rules.
import type { DocumentStore } from "../../document/store.ts";
import type { Body, PlaneRef, Quantity } from "../../document/types.ts";
import { bodyOf, newStepBase, nextBodyNumber, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import { PrimitiveEditor, type PrimitiveDraft } from "./editor.ts";
import { primitiveStep } from "./feature.ts";
import { PRIMITIVES, type PrimitiveFeature, type PrimitiveType, type SizeField } from "./spec.ts";

export interface PrimitiveHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default names of a new step ("Quader1") and of the body it may make ("Körper2"), translated by the caller. */
  names: { step(type: PrimitiveType, n: number): string; body(n: number): string };
}

function bodyRecord(host: PrimitiveHost, featureId: string): Body {
  return { id: host.store.newId("b"), name: host.names.body(nextBodyNumber(host.store.getSnapshot())), createdBy: featureId, visible: true };
}

/** The values of a new step: the centre at the origin of the plane, every size 10 mm, a new body. */
export function defaultDraft(type: PrimitiveType, plane: PlaneRef | null): PrimitiveDraft {
  const sizes: Partial<Record<SizeField, Quantity>> = {};
  for (const size of PRIMITIVES[type].sizes) sizes[size.field] = { value: FEATURE_START_LENGTH_MM, unit: "mm" };
  return { plane, centerX: 0, centerY: 0, sizes, symmetric: false, choice: { operation: "newBody", targets: [] } };
}

/** A new step; `draft` replaces the default values (a command with parameters). */
export function startPrimitive(host: PrimitiveHost, type: PrimitiveType, draft: PrimitiveDraft): PrimitiveEditor {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new PrimitiveEditor(
    { store: host.store, sync: host.sync },
    {
      type,
      id,
      name: host.names.step(type, nextNumber(doc, type)),
      rest: newStepBase(host.store),
      draft,
      // A step that works on existing bodies makes none; the record is made when the step makes one (now, or when the dialog switches to newBody).
      body: draft.choice.operation === "newBody" ? bodyRecord(host, id) : () => bodyRecord(host, id),
      editing: false,
      madeBefore: null,
    },
  );
}

/** The draft an existing step stands for. */
export function draftOf(feature: PrimitiveFeature): PrimitiveDraft {
  const sizes: Partial<Record<SizeField, Quantity>> = {};
  for (const size of PRIMITIVES[feature.type].sizes) sizes[size.field] = (feature as unknown as Record<SizeField, Quantity>)[size.field];
  const targets = feature.operation === "newBody" ? [] : [feature.body, ...(feature.moreTargets ?? [])];
  return {
    plane: feature.plane,
    centerX: feature.center.x,
    centerY: feature.center.y,
    sizes,
    symmetric: feature.type === "box" && feature.symmetric === true,
    choice: { operation: feature.operation, targets },
  };
}

/** The editor of an existing step. */
export function editPrimitive(host: PrimitiveHost, featureId: string): PrimitiveEditor {
  const doc = host.store.getSnapshot();
  const feature = primitiveStep(doc, featureId);
  if (!feature) throw new Error(`The document has no primitive step "${featureId}".`);
  const own = feature.operation === "newBody" ? bodyOf(doc, feature.body) : undefined;
  if (feature.operation === "newBody" && !own) throw new Error(`The document has no body "${feature.body}" for the step "${featureId}".`);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<PrimitiveFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new PrimitiveEditor(
    { store: host.store, sync: host.sync },
    {
      type: feature.type,
      id: feature.id,
      name: feature.name,
      rest,
      draft: draftOf(feature),
      body: own ?? (() => bodyRecord(host, featureId)),
      editing: true,
      madeBefore: own ? own.id : null,
    },
  );
}
