// The commands of the draft step: `draft.create` and `draft.edit`, for the command interface, scripts and tests. They use the same editor as the
// dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command commits
// what the dialog would commit, or nothing (one undo step).
//
// The faces, the neutral plane and the pull direction are named by the caller as the document stores them (the body and the persistent face name,
// a reference of a kind a plane or a direction can be): a command never works one out from the geometry. Whether they exist at this place of the
// timeline and whether the draft can be built is the engine's answer when the step is previewed (reference_lost, reference_ambiguous,
// draft_failed, draft_unsupported, ...).
import { expectOk } from "../../commands/common.ts";
import { array, boolean, object, optional, quantity, string, type Param } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { BodyFaceRef, GeomRef, Quantity } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { needsNoOpenSketchFor } from "../primitive-common/availability.ts";
import { readGeomRef, geomRef } from "../construction-common/params.ts";
import type { DraftDraft, DraftEditor } from "./editor.ts";
import { draftStep, sameGeomRef } from "./feature.ts";
import { DEFAULT_DRAFT_ANGLE, DRAFT_ANGLE_LIMIT_DEG } from "./spec.ts";
import { defaultDraft, draftOf, editDraft, hostOf, startDraft } from "./start.ts";

/** A pull direction: a plane (its normal) or an axis, a straight edge or a sketch line (its direction). */
function directionRef(opts: { description: string }): Param<GeomRef> {
  const asPlane = geomRef("plane", opts);
  return {
    schema: asPlane.schema,
    optional: false,
    parse(input, env, path) {
      const plane = readGeomRef(input, "plane", path);
      if (plane.ok) return plane;
      const axis = readGeomRef(input, "axis", path);
      return axis.ok ? axis : { ok: false, issues: [{ path, message: `"${path}" must be a reference that is a plane (its normal) or an axis, a straight edge or a sketch line (its direction).` }] };
    },
  };
}

const shape = {
  faces: array(
    object({ body: string({ minLength: 1, description: "Id of the body." }), face: string({ minLength: 1, description: "Persistent face name, e.g. f2:side:l1." }) }),
    { minItems: 1, description: "The faces to tilt; all of one body. Faces that join a chosen face smoothly (a fillet) are tilted along with it." },
  ),
  neutral: geomRef("plane", { description: "The neutral plane: the chosen faces are tilted about the line where they meet it (an origin plane, a construction plane or a planar face)." }),
  pull: optional(directionRef({ description: "The pull direction: a plane (its normal), an axis, a straight edge or a sketch line. Absent: the normal of the neutral plane." })),
  followNeutral: optional(boolean({ description: "true: the pull direction is the normal of the neutral plane again (takes an own direction away). Not together with pull." })),
  angle: optional(quantity("angle", { sign: "nonZero", description: `The angle between the tilted face and the pull direction (default ${DEFAULT_DRAFT_ANGLE} degrees), greater than -${DRAFT_ANGLE_LIMIT_DEG} and less than ${DRAFT_ANGLE_LIMIT_DEG}, not 0. Positive makes the body narrower along the pull direction.` })),
  angle2: optional(quantity("angle", { description: "Both sides: the angle of the other side of the neutral plane, measured against the reversed pull direction; 0 leaves that side as it is. Not together with oneSided." })),
  oneSided: optional(boolean({ description: "true: the draft has one angle again (takes the second angle away). Not together with angle2." })),
  flip: optional(boolean({ description: "true: the pull direction is reversed." })),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the draft step." }), ...shape, faces: optional(shape.faces), neutral: optional(shape.neutral) };

function hostFor(ctx: CommandContext) {
  return hostOf(ctx.model, { step: (n) => i18n.getState().t("steps.draft.stepName", { n }) });
}

function needsBody(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: "The document has no body to tilt a face of." };
}

function needsDraft(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "draft") ? true : { reason: "no_draft", message: "The document has no draft step." };
}

interface Given {
  faces?: BodyFaceRef[];
  neutral?: GeomRef;
  pull?: GeomRef;
  followNeutral?: boolean;
  angle?: Quantity;
  angle2?: Quantity;
  oneSided?: boolean;
  flip?: boolean;
}

/** The faces of one body that an earlier step makes. */
function facesOf(ctx: CommandContext, featureId: string | null, faces: readonly BodyFaceRef[]): BodyFaceRef[] {
  const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
  const first = faces[0];
  if (!first) failParams([{ path: "faces", message: "Name at least one face.", code: "required" }]);
  faces.forEach((f, i) => {
    if (f.body !== first.body) failParams([{ path: `faces.${i}.body`, message: `A draft takes faces of one body; "${f.body}" is not "${first.body}".`, code: "oneBody" }]);
    if (!offered.includes(f.body)) fail("not_found", `The document has no body "${f.body}" made by a step before this one.`, { id: f.body });
  });
  const seen = new Set<string>();
  for (const [i, f] of faces.entries()) {
    if (seen.has(f.face)) failParams([{ path: `faces.${i}.face`, message: `The face "${f.face}" is named twice.`, code: "duplicate" }]);
    seen.add(f.face);
  }
  return faces.map((f) => ({ body: f.body, face: f.face }));
}

/** An angle as a command states it: within -90 to 90 degrees, both excluded, and not 0 where a 0 would tilt nothing. */
function checkedAngle(path: string, q: Quantity, nonZero: boolean): Quantity {
  if (nonZero && q.value === 0) failParams([{ path, message: "The angle must not be 0: a draft of 0 degrees tilts nothing.", code: "zero" }]);
  if (!(Math.abs(q.value) < DRAFT_ANGLE_LIMIT_DEG)) {
    failParams([{ path, message: `The angle must be greater than -${DRAFT_ANGLE_LIMIT_DEG} and less than ${DRAFT_ANGLE_LIMIT_DEG} degrees; got ${q.value}.`, code: "angleRange" }]);
  }
  return q;
}

/** The values from the parameters, on top of the values before (a new step: the defaults). */
function draftFrom(p: Given, before: DraftDraft, faces: BodyFaceRef[]): DraftDraft {
  if (p.pull !== undefined && p.followNeutral === true) failParams([{ path: "followNeutral", message: "Give a pull direction or followNeutral, not both.", code: "notAllowed" }]);
  if (p.angle2 !== undefined && p.oneSided === true) failParams([{ path: "oneSided", message: "Give a second angle or oneSided, not both.", code: "notAllowed" }]);
  const neutral = p.neutral ?? before.neutral;
  const pull = p.followNeutral === true ? null : (p.pull ?? before.pull);
  return {
    faces,
    neutral,
    // A pull direction that is the neutral plane itself is the one that follows it.
    pull: pull !== null && sameGeomRef(pull, neutral) ? null : pull,
    angle: checkedAngle("angle", p.angle ?? before.angle, true),
    angle2: p.oneSided === true ? null : p.angle2 !== undefined ? checkedAngle("angle2", p.angle2, false) : before.angle2,
    flip: p.flip ?? before.flip,
  };
}

async function commit(editor: DraftEditor, faces: readonly BodyFaceRef[]) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, body: faces[0]?.body ?? null };
}

export function defineDraftCommands(registry: CommandRegistry): void {
  registry.define({
    id: "draft.create",
    title: "commands.draft.create",
    params: object(shape),
    available: needsBody,
    run: async (ctx, raw) => {
      const p = raw as Given;
      const faces = facesOf(ctx, null, p.faces ?? []);
      const draft = draftFrom(p, defaultDraft(faces), faces);
      return commit(startDraft(hostFor(ctx), draft), draft.faces);
    },
  });

  registry.define({
    id: "draft.edit",
    title: "commands.draft.edit",
    params: object(editShape),
    available: needsDraft,
    run: async (ctx, raw) => {
      const p = raw as Given & { feature: string };
      const id = p.feature;
      const feature = draftStep(ctx.store.getSnapshot(), id);
      if (!feature) fail("not_found", `The document has no draft step "${id}".`, { id });
      const before = draftOf(feature);
      const faces = p.faces !== undefined ? facesOf(ctx, id, p.faces) : [...before.faces];
      const draft = draftFrom(p, before, faces);
      const editor = editDraft(hostFor(ctx), id);
      editor.set(draft);
      return commit(editor, draft.faces);
    },
  });
}
