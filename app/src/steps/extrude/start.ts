// How the model starts and reopens an extrusion: a new extrusion of a sketch region, a new extrusion of a planar body face, and the
// editor of an existing step. The functions take what they need from the model (its document, its names, the engine side) as a
// context, so the model class holds no extrusion rules of its own.
import { defaultExtrudeOperation } from "../../document/extrude-input.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { Body, BodyFaceRef, ExtrudeFeature, Quantity } from "../../document/types.ts";
import { bodyOf, nextBodyNumber, nextNumber, ROOT_COMPONENT, sketchFeature } from "../../model/doc-edit.ts";
import type { ExtrudeEditor, ExtrudeExtent, ExtrudeOperation } from "../../model/editors.ts";
import { extrudeFeature } from "./doc-edit.ts";
import { ExtrudeEditorImpl, type ExtrudeEditorDeps } from "./extrude-editor.ts";

export interface ExtrudeStartContext {
  store: DocumentStore;
  /** The default names of the new step and of the body it may make ("Extrusion3", "Körper2"), translated by the caller. */
  names: { extrude(n: number): string; body(n: number): string };
  /** The length of a new extrusion. */
  defaultDistance: Quantity;
  /** What the editor needs from the engine side of the model. */
  deps: ExtrudeEditorDeps;
}

/** A new body record made by the step featureId, with the next default name ("Körper3"). */
function bodyRecord(ctx: ExtrudeStartContext, featureId: string): Body {
  const doc = ctx.store.getSnapshot();
  return { id: ctx.store.newId("b"), name: ctx.names.body(nextBodyNumber(doc)), createdBy: featureId, visible: true };
}

/**
 * A new extrusion of a sketch region. Without operation it takes the default of document/extrude-input.ts: a region of a sketch on
 * an origin plane makes a new body, one of a sketch on a body face is joined to that body.
 */
export function startExtrudeEditor(
  ctx: ExtrudeStartContext,
  init: { sketch: string; region?: string; extent?: ExtrudeExtent; distance?: Quantity; operation?: ExtrudeOperation; target?: string },
): ExtrudeEditor {
  const doc = ctx.store.getSnapshot();
  if (!sketchFeature(doc, init.sketch)) throw new Error(`The document has no sketch "${init.sketch}".`);
  const featureId = ctx.store.newId("f");
  const chosen = defaultExtrudeOperation({ kind: "profile", profile: { sketch: init.sketch, region: init.region ?? "" } }, doc);
  const operation = init.operation ?? chosen.operation;
  // A join, cut or intersect works on a body: the one named, or the body whose face the sketch lies on.
  const target = init.target ?? (chosen.operation === "join" ? chosen.target : undefined);
  if (operation !== "newBody" && target === undefined) throw new Error(`A ${operation} of a region of the sketch "${init.sketch}" needs the body to work on.`);
  // A join makes no body; the record is only made when the step makes one (now, or when the dialog switches to newBody).
  const body: Body | (() => Body) = operation === "newBody" ? bodyRecord(ctx, featureId) : () => bodyRecord(ctx, featureId);
  const feature: ExtrudeFeature = {
    id: featureId,
    type: "extrude",
    name: ctx.names.extrude(nextNumber(doc, "extrude")),
    component: ROOT_COMPONENT,
    profile: { sketch: init.sketch, region: init.region ?? "" },
    extent: init.extent ?? "oneSide",
    distance: init.distance ?? ctx.defaultDistance,
    operation,
    body: operation === "newBody" ? (body as Body).id : target!,
  };
  return new ExtrudeEditorImpl(ctx.deps, { feature, body, editing: false });
}

/** A new extrusion of a planar face of a body (joined to that body unless the operation says otherwise). */
export function startFaceExtrudeEditor(
  ctx: ExtrudeStartContext,
  init: { face: BodyFaceRef; operation?: ExtrudeOperation; target?: string; extent?: ExtrudeExtent; distance?: Quantity },
): ExtrudeEditor {
  const doc = ctx.store.getSnapshot();
  if (!bodyOf(doc, init.face.body)) throw new Error(`The document has no body "${init.face.body}".`);
  const featureId = ctx.store.newId("f");
  const chosen = defaultExtrudeOperation({ kind: "face", face: init.face });
  const operation = init.operation ?? chosen.operation;
  const target = init.target ?? (chosen.operation === "join" ? chosen.target : init.face.body);
  // A join makes no body; the record is only made when the step makes one (now, or when the dialog switches to newBody).
  const body: Body | (() => Body) = operation === "newBody" ? bodyRecord(ctx, featureId) : () => bodyRecord(ctx, featureId);
  const feature: ExtrudeFeature = {
    id: featureId,
    type: "extrude",
    name: ctx.names.extrude(nextNumber(doc, "extrude")),
    component: ROOT_COMPONENT,
    face: { body: init.face.body, face: init.face.face },
    extent: init.extent ?? "oneSide",
    distance: init.distance ?? ctx.defaultDistance,
    operation,
    body: operation === "newBody" ? (body as Body).id : target,
  };
  return new ExtrudeEditorImpl(ctx.deps, { feature, body, editing: false });
}

/** The editor of an existing extrusion step. */
export function editExtrudeEditor(ctx: ExtrudeStartContext, featureId: string): ExtrudeEditor {
  const doc = ctx.store.getSnapshot();
  const feature = extrudeFeature(doc, featureId);
  if (!feature) throw new Error(`The document has no extrusion "${featureId}".`);
  const body = bodyOf(doc, feature.body);
  if (!body) throw new Error(`The document has no body "${feature.body}" for the extrusion "${featureId}".`);
  // A newBody step brings its own body; a join step gets a new record only if the dialog makes it a newBody step.
  const own: Body | (() => Body) = feature.operation === "newBody" ? body : () => bodyRecord(ctx, featureId);
  return new ExtrudeEditorImpl(ctx.deps, { feature, body: own, editing: true });
}
