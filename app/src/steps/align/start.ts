// How an align step is started and reopened: a new step with its default values, and the editor of an existing step. The same host as the move step
// (steps/move/start.ts); only the draft and the adapter are the align's own.
import { bodiesOfStep } from "../../document/components.ts";
import type { AlignFeature } from "../../document/types.ts";
import { newStepBase, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import { MotionEditor } from "../move/editor.ts";
import { copyRecord, type MotionHost } from "../move/start.ts";
import { alignAdapter, alignDraftOf, type AlignDraft } from "./draft.ts";
import { alignStep } from "./feature.ts";

export type { MotionHost } from "../move/start.ts";
export { hostOf } from "../move/start.ts";

/** A new step; `draft` replaces the default values (a command with parameters, a selection at the start). */
export function startAlign(host: MotionHost, draft: AlignDraft): MotionEditor<AlignDraft, AlignFeature> {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  return new MotionEditor(
    { store: host.store, sync: host.sync },
    alignAdapter,
    { id, name: host.names.step(nextNumber(doc, "align")), rest: newStepBase(host.store), draft, bodies: [], makeBody: (held) => copyRecord(host, id, held), editing: false },
  );
}

/** The editor of an existing step. */
export function editAlign(host: MotionHost, featureId: string): MotionEditor<AlignDraft, AlignFeature> {
  const doc = host.store.getSnapshot();
  const feature = alignStep(doc, featureId);
  if (!feature) throw new Error(`The document has no align step "${featureId}".`);
  const own = bodiesOfStep(doc.components, featureId);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<AlignFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new MotionEditor(
    { store: host.store, sync: host.sync },
    alignAdapter,
    { id: feature.id, name: feature.name, rest, draft: alignDraftOf(feature), bodies: own, makeBody: (held) => copyRecord(host, featureId, held), editing: true },
  );
}
