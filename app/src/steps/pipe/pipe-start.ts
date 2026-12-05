// How a pipe is started and reopened: a new pipe with its start values, and the editor of an existing step. The functions take what they need (the
// document store, the engine side, the default names) as a context, so the model class holds no pipe rules of its own: the model of the window is a
// HalfCubeModelImpl, whose editor host (model/preview-host.ts) gives the store and the preview (pipeContextOf takes them from there).
import type { DocumentStore } from "../../document/store.ts";
import type { Body, GeomRef, PipeFeature } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { bodyOf, nextBodyNumber, nextNumber, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { tryEditorHost, type ModelPreviewHost } from "../../model/preview-host.ts";
import { featureNames } from "../../model/texts.ts";
import { PipeEditor } from "./pipe-editor.ts";
import { PIPE_START } from "./pipe-form.ts";

export interface PipeStartContext {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default names of the new step and of the body it may make ("Leitung1", "Körper2"), translated by the caller. */
  names: { pipe(n: number): string; body(n: number): string };
}

/**
 * The context of a model, or null when the model has no engine side (a stand-in). Structural, not an instanceof: the class of the model
 * imports the register of the steps, which would make this module part of an import cycle (preview-host.ts imports types only).
 */
export function pipeContextOf(model: HalfCubeModel, t: Translate): PipeStartContext | null {
  const host = tryEditorHost(model);
  if (!host) return null;
  return { store: host.store, sync: host.sync, names: { pipe: (n) => t("steps.pipe.defaultName", { n }), body: (n) => featureNames(t).body(n) } };
}

function bodyRecord(ctx: PipeStartContext, featureId: string): Body {
  const doc = ctx.store.getSnapshot();
  return { id: ctx.store.newId("b"), name: ctx.names.body(nextBodyNumber(doc)), createdBy: featureId, visible: true };
}

/** A new pipe along `path` (often nothing yet: the dialog opens and the path is chosen in the view), with the start values; its body is new. */
export function startPipeEditor(ctx: PipeStartContext, path: readonly GeomRef[] = []): PipeEditor {
  const doc = ctx.store.getSnapshot();
  const featureId = ctx.store.newId("f");
  const body = bodyRecord(ctx, featureId);
  const feature: PipeFeature = {
    id: featureId,
    type: "pipe",
    name: ctx.names.pipe(nextNumber(doc, "pipe")),
    component: ROOT_COMPONENT,
    path: [...path],
    section: "circular",
    sectionSize: { value: PIPE_START.sizeMm, unit: "mm" },
    hollow: false,
    operation: "newBody",
    body: body.id,
  };
  return new PipeEditor({ store: ctx.store, sync: ctx.sync }, { feature, body, editing: false });
}

/** The editor of an existing pipe step. */
export function editPipeEditor(ctx: PipeStartContext, featureId: string): PipeEditor {
  const doc = ctx.store.getSnapshot();
  const feature = doc.timeline.find((f): f is PipeFeature => f.id === featureId && f.type === "pipe");
  if (!feature) throw new Error(`The document has no pipe "${featureId}".`);
  const own: Body | (() => Body) = feature.operation === "newBody" ? (bodyOf(doc, feature.body) ?? (() => bodyRecord(ctx, featureId))) : () => bodyRecord(ctx, featureId);
  return new PipeEditor({ store: ctx.store, sync: ctx.sync }, { feature, body: own, editing: true });
}
