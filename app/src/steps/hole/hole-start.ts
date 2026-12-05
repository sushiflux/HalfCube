// How a hole is started and reopened: a new step without a place yet, and the editor of an existing step. The functions take what they need (the
// document store, the engine side, the default names) as a context, so the model class holds no hole rules of its own: the model of the window is a
// HalfCubeModelImpl, whose editor host (model/preview-host.ts) gives the store and the preview (holeContextOf takes them from there).
import type { DocumentStore } from "../../document/store.ts";
import type { HoleFeature } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { nextNumber, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { tryEditorHost, type ModelPreviewHost } from "../../model/preview-host.ts";
import { HoleEditor } from "./hole-editor.ts";
import { HOLE_START } from "./hole-form.ts";

export interface HoleStartContext {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default name of a new step ("Bohrung1"), translated by the caller. */
  names: { hole(n: number): string };
}

/** What the command gets for a step: its editor and the step as it stands (for what the form does not carry: id, name, component, suppression). */
export interface HoleStarted {
  editor: HoleEditor;
  feature: HoleFeature;
}

/**
 * The context of a model, or null when the model has no engine side (a stand-in). Structural, not an instanceof: the class of the model
 * imports the register of the steps, which would make this module part of an import cycle (preview-host.ts imports types only).
 */
export function holeContextOf(model: HalfCubeModel, t: Translate): HoleStartContext | null {
  const host = tryEditorHost(model);
  if (!host) return null;
  return { store: host.store, sync: host.sync, names: { hole: (n) => t("steps.hole.defaultName", { n }) } };
}

/** A new hole step without a place and a body: only its identity is real, the rest is what the form replaces. */
export function newHoleFeature(ctx: HoleStartContext): HoleFeature {
  const doc = ctx.store.getSnapshot();
  return {
    id: ctx.store.newId("f"),
    type: "hole",
    name: ctx.names.hole(nextNumber(doc, "hole")),
    component: ROOT_COMPONENT,
    placement: { kind: "points", points: [] },
    holeType: "simple",
    diameter: { value: HOLE_START.diameterMm, unit: "mm" },
    depth: { value: HOLE_START.depthMm, unit: "mm" },
    body: "",
  };
}

/** A new hole: nothing to preview until the form has a place and a body. */
export function startHoleEditor(ctx: HoleStartContext): HoleStarted {
  const feature = newHoleFeature(ctx);
  return { editor: new HoleEditor({ store: ctx.store, sync: ctx.sync }, { feature, draft: { missing: "placement" }, editing: false }), feature };
}

/** The editor of an existing hole step. */
export function editHoleEditor(ctx: HoleStartContext, featureId: string): HoleStarted {
  const feature = ctx.store.getSnapshot().timeline.find((f): f is HoleFeature => f.id === featureId && f.type === "hole");
  if (!feature) throw new Error(`The document has no hole "${featureId}".`);
  return { editor: new HoleEditor({ store: ctx.store, sync: ctx.sync }, { feature, draft: { feature }, editing: true }), feature };
}
