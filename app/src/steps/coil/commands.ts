// The commands of the coil step: `coil.create` and `coil.edit`, for the command interface, scripts and tests. They use the same editor as the
// dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command
// commits what the dialog would commit, or nothing.
//
// The plane is named by the caller (an origin plane or a planar body face): a command never works one out from a sketch or from the geometry.
// The values are the ones the dialog shows: the type says which two of revolutions, height and pitch count; the height is given as a length
// (reversed turns it against the plane normal); a spiral has no height and no angle.
import { expectOk, needsNoOpenSketch } from "../../commands/common.ts";
import { array, boolean, number, object, oneOf, optional, quantity, string } from "../../commands/params.ts";
import { fail, failParams, type CommandContext, type CommandRegistry } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { bodyFacePlane } from "../../document/index.ts";
import { MAX_COIL_ANGLE_DEG, MAX_COIL_REVOLUTIONS } from "../../document/kinds/coil.ts";
import type { CoilFeature, PlaneRef, Quantity } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { bodyOf } from "../../model/doc-edit.ts";
import { isNamedBy } from "../../model/reference-names.ts";
import { newComponentFor, newComponentParam } from "../common/new-component-param.ts";
import { coilContextOf, editCoilEditor, startCoilEditor } from "./coil-start.ts";
import type { CoilEditor } from "./coil-editor.ts";
import { COIL_SECTIONS, COIL_TYPES, featureFromForm, formFromFeature, type CoilForm, type CoilReading } from "./coil-form.ts";

const OPERATIONS = ["newBody", "join", "cut", "intersect"] as const;

interface Params {
  plane?: "xy" | "xz" | "yz";
  face?: { body: string; face: string };
  centerX?: number;
  centerY?: number;
  diameter?: Quantity;
  coilType?: CoilFeature["coilType"];
  revolutions?: number;
  height?: Quantity;
  pitch?: Quantity;
  angle?: Quantity;
  reversed?: boolean;
  section?: CoilFeature["section"];
  sectionSize?: Quantity;
  operation?: (typeof OPERATIONS)[number];
  targets?: string[];
  feature?: string;
}

const contextOf = (ctx: CommandContext) => {
  const t = i18n.getState().t;
  const made = coilContextOf(ctx.model, t);
  if (!made) fail("refused", "This model has no engine side; a coil cannot be previewed on it.", { reason: "no_engine_side" });
  return made;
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
function choiceOf(ctx: CommandContext, featureId: string | null, p: Params, before: Pick<CoilForm, "operation" | "targets">): Pick<CoilForm, "operation" | "targets"> {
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

/** Puts the parameters on top of the form of the step so far and hands the result to the editor; the editor checks and previews it. */
function apply(ctx: CommandContext, editor: CoilEditor, featureId: string | null, p: Params, before: CoilForm, plane: PlaneRef): void {
  const base = editor.getValues().feature;
  const coilType = p.coilType ?? before.coilType;
  const choice = choiceOf(ctx, featureId, p, before);
  const form: CoilForm = { ...before, plane, coilType, section: p.section ?? before.section, reversed: coilType !== "spiral" && (p.reversed ?? before.reversed), ...choice };
  const mm = (v: number): Quantity => ({ value: v, unit: "mm" });
  // What the type does not read is filled from the step so far; featureFromForm derives the third value.
  const reading: CoilReading = {
    errors: {},
    values: {
      diameter: p.diameter ?? base.diameter,
      revolutions: p.revolutions !== undefined ? { value: p.revolutions } : base.revolutions,
      height: p.height ?? mm(Math.abs(base.height.value)),
      pitch: p.pitch ?? base.pitch,
      angle: p.angle ?? base.angle,
      sectionSize: p.sectionSize ?? base.sectionSize,
    },
    center: { x: p.centerX ?? base.center.x, y: p.centerY ?? base.center.y },
    problems: [],
    ok: true,
  };
  editor.set({ feature: featureFromForm(base, form, reading), targets: form.targets });
}

async function commit(editor: CoilEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, body: editor.getView().bodyId };
}

function shapeOf(forEdit: boolean) {
  const common = {
    plane: optional(oneOf(["xy", "xz", "yz"] as const, { description: "An origin plane the coil stands on (give either plane or face)." })),
    face: optional(
      object(
        { body: string({ minLength: 1, description: "Id of the body." }), face: string({ minLength: 1, description: "Persistent face name, e.g. f2:top." }) },
        { description: "A planar body face the coil stands on (give either plane or face)." },
      ),
    ),
    centerX: optional(number({ description: "Centre of the coil along the first axis of the plane, mm (default 0)." })),
    centerY: optional(number({ description: "Centre of the coil along the second axis of the plane, mm (default 0)." })),
    diameter: optional(quantity("length", { sign: "positive", description: "Diameter of the coil, measured to the centre of the section (default 10 mm)." })),
    coilType: optional(
      oneOf(COIL_TYPES, {
        description:
          "Which two values define the coil: revolutionsHeight (default), revolutionsPitch, heightPitch; spiral is a flat spiral in the plane (revolutions and pitch, no height, no angle).",
      }),
    ),
    revolutions: optional(number({ min: 0, description: `Number of turns, up to ${MAX_COIL_REVOLUTIONS}; may be fractional (default 3). Read by every type except heightPitch.` })),
    height: optional(quantity("length", { sign: "positive", description: "Height of the coil along the plane normal (default 10 mm). Read by revolutionsHeight and heightPitch; reversed turns it against the normal." })),
    pitch: optional(quantity("length", { sign: "positive", description: "Rise (or, for a spiral, radial growth) per turn. Read by revolutionsPitch, heightPitch and spiral." })),
    angle: optional(quantity("angle", { sign: "any", description: `Cone angle of the coil, between -${MAX_COIL_ANGLE_DEG} and ${MAX_COIL_ANGLE_DEG} degrees (default 0). Not read by a spiral.` })),
    reversed: optional(boolean({ description: "The coil runs against the plane normal. Not for a spiral." })),
    section: optional(oneOf(COIL_SECTIONS, { description: "Shape of the wire: circular (default), square, triangleOutside (base on the inner side), triangleInside." })),
    sectionSize: optional(quantity("length", { sign: "positive", description: "Size of the wire: the diameter of a circle, the side of a square, the base and height of a triangle (default 1 mm)." })),
    operation: optional(oneOf(OPERATIONS, { description: "newBody (default) makes a new body; join, cut and intersect work on the bodies in targets." })),
    targets: optional(array(string({ minLength: 1 }), { description: "The bodies of earlier steps a join (one), cut or intersect (one or more) works on." })),
  };
  return forEdit ? { feature: string({ minLength: 1, description: "Id of the coil step." }), ...common } : common;
}

export function defineCoilCommands(registry: CommandRegistry): void {
  registry.define({
    id: "coil.create",
    title: "commands.coil.create",
    params: object({ ...shapeOf(false), newComponent: newComponentParam }),
    available: needsNoOpenSketch,
    run: async (ctx, raw) => {
      const p = raw as Params & { newComponent?: string };
      const into = newComponentFor(ctx, p.newComponent, (p.operation ?? "newBody") === "newBody");
      const plane = planeOf(ctx, p);
      const editor = startCoilEditor(contextOf(ctx), plane);
      const start = editor.getValues().feature;
      apply(ctx, editor, null, p, formFromFeature(start, ctx.store.getSnapshot().settings, false), plane);
      return into(editor, commit);
    },
  });

  registry.define({
    id: "coil.edit",
    title: "commands.coil.edit",
    params: object(shapeOf(true)),
    available: (ctx) =>
      ctx.workspace.sketch ? needsNoOpenSketch(ctx) : ctx.store.getSnapshot().timeline.some((f) => f.type === "coil") ? true : { reason: "no_coil", message: "The document has no coil step." },
    run: async (ctx, raw) => {
      const p = raw as Params;
      const id = p.feature!;
      const existing = ctx.store.getSnapshot().timeline.find((f) => f.id === id);
      if (!existing || existing.type !== "coil") fail("not_found", `The document has no coil step "${id}".`, { id });
      const editor = editCoilEditor(contextOf(ctx), id);
      const before = formFromFeature(editor.getValues().feature, ctx.store.getSnapshot().settings, false);
      apply(ctx, editor, id, p, before, p.plane !== undefined || p.face !== undefined ? planeOf(ctx, p) : before.plane);
      return commit(editor);
    },
  });
}
