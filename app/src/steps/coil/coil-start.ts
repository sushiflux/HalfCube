// How a coil is started and reopened: a new coil on a plane, and the editor of an existing step. The functions take what they need (the
// document store, the engine side, the default names) as a context, so the model class holds no coil rules of its own: the model of the
// window is a HalfCubeModelImpl, whose editor host (model/preview-host.ts) gives the store and the preview (coilContextOf takes them from there).
import type { DocumentStore } from "../../document/store.ts";
import type { Body, CoilFeature, PlaneRef } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { bodyOf, nextBodyNumber, nextNumber, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/index.ts";
import { tryEditorHost, type ModelPreviewHost } from "../../model/preview-host.ts";
import { featureNames } from "../../model/texts.ts";
import { CoilEditor } from "./coil-editor.ts";
import { COIL_START } from "./coil-form.ts";

export interface CoilStartContext {
  store: DocumentStore;
  sync: ModelPreviewHost;
  /** The default names of the new step and of the body it may make ("Spirale1", "Körper2"), translated by the caller. */
  names: { coil(n: number): string; body(n: number): string };
}

/**
 * The context of a model, or null when the model has no engine side (a stand-in). Structural, not an instanceof: the class of the model
 * imports the register of the steps, which would make this module part of an import cycle (preview-host.ts imports types only).
 */
export function coilContextOf(model: HalfCubeModel, t: Translate): CoilStartContext | null {
  const host = tryEditorHost(model);
  if (!host) return null;
  return { store: host.store, sync: host.sync, names: { coil: (n) => t("steps.coil.defaultName", { n }), body: (n) => featureNames(t).body(n) } };
}

function bodyRecord(ctx: CoilStartContext, featureId: string): Body {
  const doc = ctx.store.getSnapshot();
  return { id: ctx.store.newId("b"), name: ctx.names.body(nextBodyNumber(doc)), createdBy: featureId, visible: true };
}

/** A new coil on a plane, with the start values; its body is new. */
export function startCoilEditor(ctx: CoilStartContext, plane: PlaneRef): CoilEditor {
  const doc = ctx.store.getSnapshot();
  const featureId = ctx.store.newId("f");
  const body = bodyRecord(ctx, featureId);
  const feature: CoilFeature = {
    id: featureId,
    type: "coil",
    name: ctx.names.coil(nextNumber(doc, "coil")),
    component: ROOT_COMPONENT,
    plane,
    center: { x: 0, y: 0 },
    diameter: { value: COIL_START.diameterMm, unit: "mm" },
    coilType: "revolutionsHeight",
    revolutions: { value: COIL_START.revolutions },
    height: { value: COIL_START.heightMm, unit: "mm" },
    pitch: { value: COIL_START.heightMm / COIL_START.revolutions, unit: "mm" },
    angle: { value: 0, unit: "deg" },
    section: "circular",
    sectionSize: { value: COIL_START.sectionMm, unit: "mm" },
    operation: "newBody",
    body: body.id,
  };
  return new CoilEditor({ store: ctx.store, sync: ctx.sync }, { feature, body, editing: false });
}

/** The editor of an existing coil step. */
export function editCoilEditor(ctx: CoilStartContext, featureId: string): CoilEditor {
  const doc = ctx.store.getSnapshot();
  const feature = doc.timeline.find((f): f is CoilFeature => f.id === featureId && f.type === "coil");
  if (!feature) throw new Error(`The document has no coil "${featureId}".`);
  const own: Body | (() => Body) = feature.operation === "newBody" ? (bodyOf(doc, feature.body) ?? (() => bodyRecord(ctx, featureId))) : () => bodyRecord(ctx, featureId);
  return new CoilEditor({ store: ctx.store, sync: ctx.sync }, { feature, body: own, editing: true });
}
