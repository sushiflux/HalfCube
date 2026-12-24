// The commands of the hole step: `hole.create` and `hole.edit`, for the command interface, scripts and tests. They use the same editor as the
// dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command
// commits what the dialog would commit, or nothing.
//
// Where the holes go is named by the caller and never worked out from the geometry: sketch points or the centres of sketch circles and arcs
// (`points`), or one planar face with two of its straight edges and the distances from them (`face`, `edge1`, `distance1`, `edge2`, `distance2`).
// The numbers are the ones the dialog shows; a size of the standard tables ("M6") fills the diameter, the counterbore and the countersink the
// way the dialog does, and explicit numbers win over it.
import { expectOk, needsNoOpenSketch } from "../../commands/common.ts";
import { array, boolean, object, oneOf, optional, quantity, string } from "../../commands/params.ts";
import { fail, failParams, type CommandContext, type CommandRegistry } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { GeomRef, HoleFeature, Quantity } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { bodyOf } from "../../model/doc-edit.ts";
import {
  featureFromForm,
  formFromFeature,
  HOLE_TYPES,
  readForm,
  withSize,
  withSizeText,
  type HoleForm,
  type HoleFormProblem,
} from "./hole-form.ts";
import { editHoleEditor, holeContextOf, startHoleEditor, type HoleStarted } from "./hole-start.ts";
import { maxPitch } from "../common/metric-pitches.ts";
import { CLEARANCE_FITS, sizeRow, type ClearanceFit } from "./standards.ts";

interface Params {
  points?: { sketch: string; curve?: string; point?: string }[];
  face?: { body: string; face: string };
  edge1?: string;
  edge2?: string;
  distance1?: Quantity;
  distance2?: Quantity;
  body?: string;
  holeType?: HoleFeature["holeType"];
  size?: string;
  fit?: ClearanceFit;
  threaded?: boolean;
  pitch?: Quantity;
  diameter?: Quantity;
  throughAll?: boolean;
  depth?: Quantity;
  tip?: boolean;
  tipAngle?: Quantity;
  counterboreDiameter?: Quantity;
  counterboreDepth?: Quantity;
  countersinkDiameter?: Quantity;
  countersinkAngle?: Quantity;
  feature?: string;
}

const contextOf = (ctx: CommandContext) => {
  const t = i18n.getState().t;
  const made = holeContextOf(ctx.model, t);
  if (!made) fail("refused", "This model has no engine side; a hole cannot be previewed on it.", { reason: "no_engine_side" });
  return made;
};

/** What a quantity is written as in a field: its formula when it has one, otherwise number and unit (read back by the same parser as typed input). */
const textOf = (q: Quantity): string => q.expression ?? `${q.value} ${q.unit}`;

const PROBLEM_TEXTS: Record<HoleFormProblem, { path: string; message: string }> = {
  cboreDiameter: { path: "counterboreDiameter", message: "The counterbore diameter must be greater than the hole diameter." },
  cboreDepth: { path: "counterboreDepth", message: "The counterbore depth must be less than the depth of the hole." },
  csinkDiameter: { path: "countersinkDiameter", message: "The countersink diameter must be greater than the hole diameter." },
  csinkAngle: { path: "countersinkAngle", message: "The countersink angle must be below 180 degrees." },
  csinkDepth: { path: "countersinkDiameter", message: "The countersink goes deeper than the hole; make the hole deeper or the countersink smaller." },
  tipAngle: { path: "tipAngle", message: "The drill point angle must be below 180 degrees." },
  noThreadSize: { path: "size", message: "A hole for a thread needs a size of the tables (M1.6 to M36)." },
};

/** The sketch points and circle centres the parameters name, as references. */
function pointsOf(p: Params): GeomRef[] {
  return p.points!.map((item, i): GeomRef => {
    if ((item.curve === undefined) === (item.point === undefined)) failParams([{ path: `points.${i}`, message: "Name exactly one of curve (a circle or arc, its centre) and point (a sketch point).", code: "onePlace" }]);
    return item.curve !== undefined ? { kind: "sketchCurve", sketch: item.sketch, curve: item.curve } : { kind: "sketchPoint", sketch: item.sketch, point: item.point! };
  });
}

/** Puts the parameters on top of the form of the step so far; the form's own rules (readForm) and the editor's checks decide whether it is a step. */
function formOf(ctx: CommandContext, before: HoleForm, p: Params): HoleForm {
  const form: HoleForm = p.size !== undefined ? withSizeText(before, p.size) : { ...before };
  if (p.points !== undefined && p.face !== undefined) failParams([{ path: "face", message: "Name either points or face, not both.", code: "onePlacement" }]);
  if (p.points !== undefined) {
    if (p.points.length === 0) failParams([{ path: "points", message: "Name at least one point.", code: "required" }]);
    form.mode = "points";
    form.points = pointsOf(p);
  }
  if (p.face !== undefined) {
    form.mode = "face";
    form.face = { body: p.face.body, face: p.face.face };
    // The edges and the body belong to the face's body.
    form.edge1 = null;
    form.edge2 = null;
    if (p.body === undefined) form.body = p.face.body;
  }
  if (form.mode === "face" && form.face) {
    if (p.edge1 !== undefined) form.edge1 = { body: form.face.body, edge: p.edge1 };
    if (p.edge2 !== undefined) form.edge2 = { body: form.face.body, edge: p.edge2 };
    if (form.edge1 && form.edge1.body !== form.face.body) form.edge1 = { body: form.face.body, edge: form.edge1.edge };
    if (form.edge2 && form.edge2.body !== form.face.body) form.edge2 = { body: form.face.body, edge: form.edge2.edge };
  } else if (p.edge1 !== undefined || p.edge2 !== undefined || p.distance1 !== undefined || p.distance2 !== undefined) {
    failParams([{ path: "face", message: "Edges and distances belong to a hole on a face; name the face.", code: "faceNeeded" }]);
  }
  if (p.distance1 !== undefined) form.distance1 = textOf(p.distance1);
  if (p.distance2 !== undefined) form.distance2 = textOf(p.distance2);
  if (p.body !== undefined) form.body = p.body;

  if (p.holeType !== undefined) form.holeType = p.holeType;
  if (p.fit !== undefined) form.fit = p.fit;
  if (p.threaded !== undefined) form.threaded = p.threaded;
  if (p.pitch !== undefined) {
    if (!form.threaded) failParams([{ path: "pitch", message: "Only a hole for a thread has a pitch; give threaded: true.", code: "notAllowed" }]);
    const nominal = sizeRow(form.size)?.nominal;
    const max = nominal === undefined ? Infinity : maxPitch(nominal);
    if (p.pitch.value > max) failParams([{ path: "pitch", message: `The pitch of ${p.pitch.value} mm is too coarse for ${form.size}: at most ${Number(max.toFixed(3))} mm leave the thread a core.`, code: "tooLarge" }]);
    form.pitch = p.pitch;
  }
  // A size of the tables fills the numbers first; the explicit numbers below win over it.
  const settings = ctx.store.getSnapshot().settings;
  const sized = p.size !== undefined || p.fit !== undefined || p.threaded !== undefined || p.pitch !== undefined || p.holeType !== undefined ? withSize(form, settings, false) : form;

  if (p.throughAll === true && p.depth !== undefined) failParams([{ path: "depth", message: "A hole through all has no depth; give either throughAll or depth.", code: "oneEnd" }]);
  if (p.throughAll === true) sized.end = "through";
  else if (p.depth !== undefined || p.throughAll === false) sized.end = "blind";
  if (p.depth !== undefined) sized.depth = textOf(p.depth);
  if (p.tipAngle !== undefined) {
    sized.tip = true;
    sized.tipAngle = textOf(p.tipAngle);
  }
  if (p.tip !== undefined) sized.tip = p.tip;
  if (sized.end === "through" && (p.tip === true || p.tipAngle !== undefined)) failParams([{ path: "tipAngle", message: "A hole through all has no drill point.", code: "noTip" }]);
  if (p.diameter !== undefined) sized.diameter = textOf(p.diameter);
  if (p.counterboreDiameter !== undefined) sized.counterboreDiameter = textOf(p.counterboreDiameter);
  if (p.counterboreDepth !== undefined) sized.counterboreDepth = textOf(p.counterboreDepth);
  if (p.countersinkDiameter !== undefined) sized.countersinkDiameter = textOf(p.countersinkDiameter);
  if (p.countersinkAngle !== undefined) sized.countersinkAngle = textOf(p.countersinkAngle);
  return sized;
}

/** Reads the form like the dialog and hands the step to the editor; anything the form cannot read is a parameter error naming the field. */
function apply(ctx: CommandContext, started: HoleStarted, featureId: string | null, p: Params): void {
  const settings = ctx.store.getSnapshot().settings;
  const form = formOf(ctx, formFromFeature(started.feature, settings, false), p);
  const reading = readForm(form, { settings, decimalComma: false });
  const issues = [
    ...Object.entries(reading.errors).map(([field, error]) => ({ path: field, message: `The value of ${field} ("${error?.text ?? ""}") cannot be used: ${error?.error ?? "invalid"}.`, code: error?.error })),
    ...reading.problems.map((problem) => ({ path: PROBLEM_TEXTS[problem].path, message: PROBLEM_TEXTS[problem].message, code: problem })),
  ];
  if (issues.length > 0) failParams(issues);
  if (reading.missing === "placement") failParams([{ path: "points", message: "Say where the holes go: points (sketch points or circle centres), or a face with edge1, edge2 and the distances.", code: "required" }]);
  if (reading.missing === "body") failParams([{ path: "body", message: "Name the body the holes are cut into.", code: "required" }]);
  if (!bodyOf(ctx.store.getSnapshot(), form.body)) fail("not_found", `The document has no body "${form.body}".`, { id: form.body });
  if (!bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent).includes(form.body)) fail("refused", `The body "${form.body}" is not made by a step before this one.`, { reason: "target_not_before", id: form.body });
  started.editor.set({ feature: featureFromForm(started.feature, form, reading) });
}

async function commit(started: HoleStarted) {
  const outcome = await started.editor.commit();
  if (!outcome.ok) {
    started.editor.cancel();
    expectOk(outcome);
  }
  return { feature: started.editor.featureId };
}

function shapeOf(forEdit: boolean) {
  const common = {
    points: optional(
      array(
        object(
          {
            sketch: string({ minLength: 1, description: "Id of an earlier sketch step." }),
            curve: optional(string({ minLength: 1, description: "A circle or arc of that sketch: the hole goes at its centre." })),
            point: optional(string({ minLength: 1, description: "A point of that sketch." })),
          },
          { description: "One place: a circle or arc (curve) or a point (point) of a sketch; exactly one of the two." },
        ),
        { minItems: 1, description: "The places of the holes, one hole each, drilled along the normal of the sketch into the material (give either points or face)." },
      ),
    ),
    face: optional(
      object(
        { body: string({ minLength: 1, description: "Id of the body." }), face: string({ minLength: 1, description: "Persistent face name, e.g. f2:end." }) },
        { description: "A planar body face the hole stands on, drilled against its outward normal (give either points or face). The body is the one the hole is cut into unless body says otherwise." },
      ),
    ),
    edge1: optional(string({ minLength: 1, description: "Persistent name of a straight edge of the face, e.g. f2:end:l1; distance1 is measured from it." })),
    distance1: optional(quantity("length", { sign: "any", description: "Distance of the hole axis from edge1, at least 0 (default 10 mm)." })),
    edge2: optional(string({ minLength: 1, description: "Persistent name of a second straight edge of the face that is not parallel to edge1." })),
    distance2: optional(quantity("length", { sign: "any", description: "Distance of the hole axis from edge2, at least 0 (default 10 mm)." })),
    body: optional(string({ minLength: 1, description: "Id of the body the holes are cut into (from a step before this one)." })),
    holeType: optional(oneOf(HOLE_TYPES, { description: "simple (default), counterbore or countersink." })),
    size: optional(string({ description: "A metric size of the tables (M1.6 to M36): fills the diameter, the counterbore and the countersink; explicit numbers win." })),
    fit: optional(oneOf(CLEARANCE_FITS, { description: "The clearance of a hole for a screw of that size: fine, medium (default) or coarse (ISO 273)." })),
    threaded: optional(boolean({ description: "The hole is for a thread: its diameter is the thread hole (nominal size minus pitch) and the step carries a cosmetic thread of the size (no geometry)." })),
    pitch: optional(quantity("length", { sign: "positive", description: "The pitch of that thread. Default: the coarse pitch of the size; unchanged when editing without a size." })),
    diameter: optional(quantity("length", { sign: "positive", description: "Diameter of the hole (default 10 mm)." })),
    throughAll: optional(boolean({ description: "The hole goes through the whole body; excludes depth." })),
    depth: optional(quantity("length", { sign: "positive", description: "Depth of a blind hole, without the drill point (default 10 mm)." })),
    tip: optional(boolean({ description: "A blind hole ends in a drill point instead of a flat bottom (118 degrees unless tipAngle says otherwise)." })),
    tipAngle: optional(quantity("angle", { sign: "positive", description: "Angle of the drill point, between 0 and 180 degrees; implies tip." })),
    counterboreDiameter: optional(quantity("length", { sign: "positive", description: "Counterbore only: its diameter, greater than the hole diameter." })),
    counterboreDepth: optional(quantity("length", { sign: "positive", description: "Counterbore only: its depth, less than the depth of the hole." })),
    countersinkDiameter: optional(quantity("length", { sign: "positive", description: "Countersink only: the diameter at the top, greater than the hole diameter." })),
    countersinkAngle: optional(quantity("angle", { sign: "positive", description: "Countersink only: the total angle of the cone, below 180 degrees (default 90)." })),
  };
  return forEdit ? { feature: string({ minLength: 1, description: "Id of the hole step." }), ...common } : common;
}

export function defineHoleCommands(registry: CommandRegistry): void {
  registry.define({
    id: "hole.create",
    title: "commands.hole.create",
    params: object(shapeOf(false)),
    available: needsNoOpenSketch,
    run: async (ctx, raw) => {
      const started = startHoleEditor(contextOf(ctx));
      try {
        apply(ctx, started, null, raw);
      } catch (error) {
        started.editor.cancel();
        throw error;
      }
      return commit(started);
    },
  });

  registry.define({
    id: "hole.edit",
    title: "commands.hole.edit",
    params: object(shapeOf(true)),
    available: (ctx) =>
      ctx.workspace.sketch ? needsNoOpenSketch(ctx) : ctx.store.getSnapshot().timeline.some((f) => f.type === "hole") ? true : { reason: "no_hole", message: "The document has no hole step." },
    run: async (ctx, raw) => {
      const p = raw as Params;
      const id = p.feature!;
      const existing = ctx.store.getSnapshot().timeline.find((f) => f.id === id);
      if (!existing || existing.type !== "hole") fail("not_found", `The document has no hole step "${id}".`, { id });
      const started = editHoleEditor(contextOf(ctx), id);
      try {
        apply(ctx, started, id, p);
      } catch (error) {
        started.editor.cancel();
        throw error;
      }
      return commit(started);
    },
  });
}
