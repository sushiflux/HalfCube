// How a split body step is started and reopened: a new step with its default values, and the editor of an existing step. The functions take what they
// need from the model (its document, the engine side, the default names) as a host, so no model class holds split rules.
import { bodiesOfStep } from "../../document/components.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { Body, SplitBodyFeature } from "../../document/types.ts";
import { newStepBase, nextBodyNumber, nextNumber, type StepBase } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import type { SplitCommandKind } from "../split-common/command.ts";
import { SplitEditor, type SplitAdapter } from "../split-common/editor.ts";
import { splitBodyFeature, splitBodyStep, withSplitBody } from "./feature.ts";
import type { SplitBodyDraft, SplitBodyTarget } from "./spec.ts";

export interface SplitBodyHost {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default names of a new step ("Körper teilen1") and of the bodies of its further pieces ("Körper2"), translated by the caller. */
  names: { step(n: number): string; body(n: number): string };
}

/** The store and the engine side of a model, with the default names; a model without an engine side is a clear error. */
export function hostOf(model: HalfCubeModel, names: SplitBodyHost["names"]): SplitBodyHost {
  const host = editorHostOf(model, "a split body step");
  return { store: host.store, sync: host.sync, names };
}

export const splitBodyAdapter: SplitAdapter<SplitBodyDraft, SplitBodyFeature> = {
  type: "splitBody",
  feature: (id, name, draft, rest) => splitBodyFeature(id, name, draft, rest),
  place: (committed, feature, bodies) => withSplitBody(committed, feature, bodies),
  incomplete: (draft) => (draft.body === null ? { kind: "incomplete", what: "body" } : draft.tools.length === 0 ? { kind: "incomplete", what: "tools" } : null),
  listsBodies: true,
};

/** The values of a new step: the body that is selected (or none), no tool yet, faces not extended, a click on a face is the face. */
export function defaultDraft(body: string | null = null): SplitBodyDraft {
  return { body, tools: [], extendTool: false, toolKind: "surface" };
}

/** The draft an existing step stands for; the next click on a face is for the kind of its first tool. */
export function draftOf(feature: SplitBodyFeature): SplitBodyDraft {
  return { body: feature.body, tools: feature.tools, extendTool: feature.extendTool, toolKind: feature.tools[0]?.kind === "body" ? "body" : "surface" };
}

/** A body record for a further piece; its default name counts on from the document's bodies and the records the step holds already. */
export function pieceRecord(host: SplitBodyHost, featureId: string, held: readonly Body[]): Body {
  const doc = host.store.getSnapshot();
  const n = nextBodyNumber({ components: [...doc.components, { id: "", name: "", bodies: [...held] }] });
  return { id: host.store.newId("b"), name: host.names.body(n), createdBy: featureId, visible: true };
}

/**
 * A new step; `draft` replaces the default values (a command with parameters, a selection at the start). It starts with one record, for a split in
 * two (the most common case); the engine's first answer says how many pieces there are and the editor lists as many.
 */
export function startSplitBody(host: SplitBodyHost, draft: SplitBodyDraft): SplitEditor<SplitBodyDraft, SplitBodyFeature> {
  const doc = host.store.getSnapshot();
  const id = host.store.newId("f");
  const first = pieceRecord(host, id, []);
  return new SplitEditor({ store: host.store, sync: host.sync }, splitBodyAdapter, {
    id,
    name: host.names.step(nextNumber(doc, "splitBody")),
    rest: newStepBase(host.store),
    draft,
    bodies: [first],
    makeBody: (held) => pieceRecord(host, id, held),
    editing: false,
  });
}

/** The editor of an existing step, with the records of its pieces as the document lists them. */
export function editSplitBody(host: SplitBodyHost, featureId: string): SplitEditor<SplitBodyDraft, SplitBodyFeature> {
  const doc = host.store.getSnapshot();
  const feature = splitBodyStep(doc, featureId);
  if (!feature) throw new Error(`The document has no split body step "${featureId}".`);
  const own = bodiesOfStep(doc.components, featureId);
  // What the draft does not carry stays as the step has it.
  const rest: StepBase<SplitBodyFeature> = { component: feature.component, ...(feature.suppressed ? { suppressed: true as const } : {}) };
  return new SplitEditor({ store: host.store, sync: host.sync }, splitBodyAdapter, {
    id: feature.id,
    name: feature.name,
    rest,
    draft: draftOf(feature),
    bodies: own,
    makeBody: (held) => pieceRecord(host, featureId, held),
    editing: true,
  });
}

/** The kind as the dialog command uses it. */
export function commandKind(host: SplitBodyHost): SplitCommandKind<SplitBodyDraft, SplitBodyFeature, SplitBodyTarget> {
  return {
    type: "splitBody",
    start: (draft) => startSplitBody(host, draft),
    edit: (featureId) => editSplitBody(host, featureId),
    firstActive: (draft) => (draft.body === null ? "body" : "tools"),
    bodyOf: (draft) => draft.body,
    // A lost tool is chosen again; the body stays (a body that is gone is named by its failed step, not lost).
    cleared: (draft) => ({ ...draft, tools: [] }),
  };
}
