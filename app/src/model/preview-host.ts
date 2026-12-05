// The engine side of a model as the editors of the step kinds use it: the document store and the preview of a step (what the dialog shows
// while its values are typed). The kinds used to read `sync` off the model implementation by a cast or by duck typing, each in its own words;
// HalfCubeModel.editorHost() is the one official way, and editorHostOf / tryEditorHost are what a kind calls (they also take a model that
// only has the old public `sync`, so nothing breaks while the kinds are switched over).
import type { Reply } from "../engine/client.ts";
import type { DocumentStore } from "../document/store.ts";
import type { HalfCubeModel } from "./editors.ts";
import type { LatestResult } from "./latest-only.ts";
import type { ModelPreview } from "./model-sync.ts";

/**
 * Showing a step before it is committed: the preview is the committed document plus the step (`ModelPreview.build`), sent to the engine as a
 * preview request; the answer is for exactly that state. ModelSync is one (structurally), so an editor typed with this takes the real one.
 */
export interface ModelPreviewHost {
  setPreview(preview: ModelPreview): Promise<LatestResult<Reply<"model.sync">>>;
  /** Ends the preview: the committed document is shown again. */
  clearPreview(): Promise<LatestResult<Reply<"model.sync">>>;
}

/** What the editor of a step needs from the model: where it commits (the store) and how it previews (the engine side). */
export interface ModelEditorHost {
  readonly store: DocumentStore;
  readonly sync: ModelPreviewHost;
}

const isPreviewHost = (value: unknown): value is ModelPreviewHost =>
  typeof value === "object" && value !== null && typeof (value as ModelPreviewHost).setPreview === "function" && typeof (value as ModelPreviewHost).clearPreview === "function";

/**
 * The editor host of a model, or null when it has no engine side (a stand-in without one). The model's own `editorHost()` first; a model
 * that has only the public `sync` of the implementation (before it offered the host) still works.
 */
export function tryEditorHost(model: HalfCubeModel): ModelEditorHost | null {
  const own = model.editorHost?.();
  if (own) return own;
  const sync: unknown = (model as { sync?: unknown }).sync;
  return isPreviewHost(sync) ? { store: model.document, sync } : null;
}

/** Like tryEditorHost, but a model without an engine side is a clear error naming what could not be previewed ("a thread step"). */
export function editorHostOf(model: HalfCubeModel, what: string): ModelEditorHost {
  const host = tryEditorHost(model);
  if (!host) throw new Error(`This model has no engine side (sync); ${what} cannot be previewed on it.`);
  return host;
}
