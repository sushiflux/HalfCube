// The commands of the primitive steps: `<kind>.create` and `<kind>.edit` for box, cylinder, sphere and torus, for the command interface, scripts
// and tests. They use the same editor as the dialog, which previews the values through the engine and commits only after the preview of exactly
// these values succeeded, so a command commits what the dialog would commit, or nothing.
//
// The plane is named by the caller (an origin plane or a planar body face): a command never works one out from a sketch or from the geometry.
import { newComponentFor, newComponentParam } from "../common/new-component-param.ts";
import { needsNoOpenSketchFor } from "./availability.ts";
import { expectOk } from "../../commands/common.ts";
import { array, boolean, number, object, oneOf, optional, quantity, string, type Shape } from "../../commands/params.ts";
import { fail, failParams, type CommandContext, type CommandRegistry } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { bodyFacePlane } from "../../document/index.ts";
import type { PlaneRef, Quantity } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { isNamedBy } from "../../model/reference-names.ts";
import { bodyOf } from "../../model/doc-edit.ts";
import { primitiveStep } from "./feature.ts";
import { hostOf } from "./host.ts";
import { defaultDraft, draftOf, editPrimitive, startPrimitive } from "./start.ts";
import { PRIMITIVES, type PrimitiveType, type SizeField } from "./spec.ts";
import { tubeTooWide } from "./form.ts";
import type { PrimitiveDraft } from "./editor.ts";

const OPERATIONS = ["newBody", "join", "cut", "intersect"] as const;

interface Params {
  plane?: "xy" | "xz" | "yz";
  face?: { body: string; face: string };
  centerX?: number;
  centerY?: number;
  symmetric?: boolean;
  operation?: (typeof OPERATIONS)[number];
  targets?: string[];
  feature?: string;
  [size: string]: unknown;
}

const hostFor = (ctx: CommandContext) => {
  const t = () => i18n.getState().t;
  return hostOf(ctx.model, { step: (kind, n) => t()(`steps.${kind}.stepName`, { n }), body: (n) => featureNames(t()).body(n) });
};

/** The plane the parameters name; a face is looked up in the shown model for its normal, which gives the up direction of the frame. */
function planeOf(ctx: CommandContext, p: Params): PlaneRef {
  if ((p.plane === undefined) === (p.face === undefined)) failParams([{ path: "", message: "Name exactly one plane: plane (an origin plane) or face (a planar body face).", code: "onePlane" }]);
  if (p.plane !== undefined) return { kind: "originPlane", plane: p.plane };
  const face = p.face!;
  if (!bodyOf(ctx.store.getSnapshot(), face.body)) fail("not_found", `The document has no body "${face.body}".`, { id: face.body });
  const shown = ctx.model.getModelView().bodies.find((b) => b.id === face.body && !b.preview)?.faces.find((f) => isNamedBy(f, face.face));
  if (!shown) fail("refused", `The body "${face.body}" has no face "${face.face}" in the shown model.`, { reason: "face_not_found", id: face.face });
  if (!shown.plane) fail("refused", `The face "${face.face}" of the body "${face.body}" is not planar.`, { reason: "face_not_planar", id: face.face });
  return bodyFacePlane({ body: face.body, face: face.face }, shown.plane.normal);
}

/** The operation and its targets: a join takes exactly one body, cut and intersect one or more, newBody none. */
function choiceOf(ctx: CommandContext, featureId: string | null, p: Params, before: PrimitiveDraft["choice"]): PrimitiveDraft["choice"] {
  const operation = p.operation ?? before.operation;
  const targets = operation === "newBody" ? [] : (p.targets ?? before.targets);
  if (operation === "newBody" && p.targets !== undefined) failParams([{ path: "targets", message: "A new body has no target bodies.", code: "notAllowed" }]);
  if (operation !== "newBody") {
    if (targets.length === 0) failParams([{ path: "targets", message: `${operation} needs the body it works on in targets.`, code: "required" }]);
    if (operation === "join" && targets.length > 1) failParams([{ path: "targets", message: "A join changes exactly one body; name one.", code: "tooMany" }]);
    const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
    for (const id of targets) if (!offered.includes(id)) fail("refused", `The body "${id}" is not made by a step before this one.`, { reason: "target_not_before", id });
  }
  return { operation, targets };
}

function sizesOf(type: PrimitiveType, p: Params, before: PrimitiveDraft["sizes"]): Partial<Record<SizeField, Quantity>> {
  const sizes = { ...before };
  for (const s of PRIMITIVES[type].sizes) {
    const given = p[s.field] as Quantity | undefined;
    if (given !== undefined) sizes[s.field] = given;
  }
  if (type === "torus" && tubeTooWide(sizes)) failParams([{ path: "minorDiameter", message: "The tube diameter must be smaller than the ring diameter.", code: "tubeTooWide" }]);
  return sizes;
}

async function commit(editor: ReturnType<typeof startPrimitive>) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, body: editor.bodyId };
}

function shapeOf(type: PrimitiveType, forEdit: boolean): Shape {
  const spec = PRIMITIVES[type];
  const sizes: Shape = {};
  for (const s of spec.sizes) {
    sizes[s.field] = optional(
      quantity("length", { sign: s.sign, description: `${s.field} (default 10 mm)${s.field === "height" ? "; with symmetric the total height" : ""}.` }),
    );
  }
  const common: Shape = {
    plane: optional(oneOf(["xy", "xz", "yz"] as const, { description: "An origin plane the solid stands on (give either plane or face)." })),
    face: optional(
      object(
        { body: string({ minLength: 1, description: "Id of the body." }), face: string({ minLength: 1, description: "Persistent face name, e.g. f2:top." }) },
        { description: "A planar body face the solid stands on (give either plane or face)." },
      ),
    ),
    centerX: optional(number({ description: "Centre along the first axis of the plane, mm (default 0)." })),
    centerY: optional(number({ description: "Centre along the second axis of the plane, mm (default 0)." })),
    ...(spec.symmetric ? { symmetric: optional(boolean({ description: "The height is the total thickness, half on each side of the plane." })) } : {}),
    ...sizes,
    operation: optional(oneOf(OPERATIONS, { description: "newBody (default) makes a new body; join, cut and intersect work on the bodies in targets." })),
    targets: optional(array(string({ minLength: 1 }), { description: "The bodies of earlier steps a join (one), cut or intersect (one or more) works on." })),
  };
  // An edit may change any of them; the plane is given only to move the solid to another plane.
  return forEdit ? { feature: string({ minLength: 1, description: `Id of the ${type} step.` }), ...common } : common;
}

export function definePrimitiveCommands(type: PrimitiveType) {
  return (registry: CommandRegistry): void => {
    registry.define({
      id: `${type}.create`,
      title: `commands.${type}.create`,
      params: object({ ...shapeOf(type, false), newComponent: newComponentParam }),
      available: needsNoOpenSketchFor,
      run: async (ctx, raw) => {
        const p = raw as Params & { newComponent?: string };
        const base = defaultDraft(type, planeOf(ctx, p));
        const draft: PrimitiveDraft = {
          ...base,
          centerX: p.centerX ?? 0,
          centerY: p.centerY ?? 0,
          symmetric: PRIMITIVES[type].symmetric && p.symmetric === true,
          sizes: sizesOf(type, p, base.sizes),
          choice: choiceOf(ctx, null, p, base.choice),
        };
        const into = newComponentFor(ctx, p.newComponent, draft.choice.operation === "newBody");
        return into(startPrimitive(hostFor(ctx), type, draft), commit);
      },
    });

    registry.define({
      id: `${type}.edit`,
      title: `commands.${type}.edit`,
      params: object(shapeOf(type, true)),
      available: (ctx) => (ctx.workspace.sketch ? needsNoOpenSketchFor(ctx) : ctx.store.getSnapshot().timeline.some((f) => f.type === type) ? true : { reason: `no_${type}`, message: `The document has no ${type} step.` }),
      run: async (ctx, raw) => {
        const p = raw as Params;
        const id = p.feature!;
        const feature = primitiveStep(ctx.store.getSnapshot(), id);
        if (!feature || feature.type !== type) fail("not_found", `The document has no ${type} step "${id}".`, { id });
        const before = draftOf(feature);
        const draft: PrimitiveDraft = {
          plane: p.plane !== undefined || p.face !== undefined ? planeOf(ctx, p) : before.plane,
          centerX: p.centerX ?? before.centerX,
          centerY: p.centerY ?? before.centerY,
          symmetric: PRIMITIVES[type].symmetric && (p.symmetric ?? before.symmetric),
          sizes: sizesOf(type, p, before.sizes),
          choice: choiceOf(ctx, id, p, before.choice),
        };
        const editor = editPrimitive(hostFor(ctx), id);
        editor.set(draft);
        return commit(editor);
      },
    });
  };
}
