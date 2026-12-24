// The commands of the offset face step: `offsetFace.create` and `offsetFace.edit`, for the command interface, scripts and tests. They use the same
// editor as the dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a
// command commits what the dialog would commit, or nothing (one undo step).
//
// The faces are named by the caller as the document stores them (the body and the persistent face name): a command never works one out from the
// geometry. Whether a face exists at this place of the timeline and whether it can move that far is the engine's answer when the step is previewed
// (reference_lost, offset_face_through, offset_face_tangent, ...).
import { expectOk } from "../../commands/common.ts";
import { array, object, oneOf, optional, quantity, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { BodyFaceRef, Quantity } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { needsNoOpenSketchFor } from "../primitive-common/availability.ts";
import type { OffsetFaceDraft, OffsetFaceEditor } from "./editor.ts";
import { offsetFaceStep } from "./feature.ts";
import type { OffsetFaceTool } from "./spec.ts";
import { defaultDraft, draftOf, editOffsetFace, hostOf, startOffsetFace } from "./start.ts";

const TOOLS: readonly OffsetFaceTool[] = ["offsetFace", "pressPull"];

const shape = {
  faces: array(
    object({ body: string({ minLength: 1, description: "Id of the body." }), face: string({ minLength: 1, description: "Persistent face name, e.g. f2:end." }) }),
    { minItems: 1, description: "The faces to move; all of one body." },
  ),
  distance: optional(quantity("length", { sign: "nonZero", description: "How far the faces move along their normals (default 10 mm); positive out of the material, negative into it; not 0." })),
  tool: optional(oneOf(TOOLS, { description: "Which command the step is named after: offsetFace (default) or pressPull. Only its name and icon follow it." })),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the offset face step." }), ...shape, faces: optional(shape.faces) };

function hostFor(ctx: CommandContext) {
  return hostOf(ctx.model, { step: (n) => i18n.getState().t("steps.offsetFace.stepName", { n }) });
}

function needsBody(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: "The document has no body whose faces could move." };
}

function needsOffsetFace(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "offsetFace") ? true : { reason: "no_offset_face", message: "The document has no offset face step." };
}

interface Given {
  faces?: BodyFaceRef[];
  distance?: Quantity;
  tool?: OffsetFaceTool;
}

/** The faces of one body that an earlier step makes, each once. */
function facesOf(ctx: CommandContext, featureId: string | null, faces: readonly BodyFaceRef[]): BodyFaceRef[] {
  const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
  const first = faces[0];
  if (!first) failParams([{ path: "faces", message: "Name at least one face.", code: "required" }]);
  faces.forEach((f, i) => {
    if (f.body !== first.body) failParams([{ path: `faces.${i}.body`, message: `An offset takes faces of one body; "${f.body}" is not "${first.body}".`, code: "oneBody" }]);
    if (!offered.includes(f.body)) fail("not_found", `The document has no body "${f.body}" made by a step before this one.`, { id: f.body });
  });
  const seen = new Set<string>();
  for (const [i, f] of faces.entries()) {
    if (seen.has(f.face)) failParams([{ path: `faces.${i}.face`, message: `The face "${f.face}" is named twice.`, code: "duplicate" }]);
    seen.add(f.face);
  }
  return faces.map((f) => ({ body: f.body, face: f.face }));
}

async function commit(editor: OffsetFaceEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, body: editor.bodyId };
}

export function defineOffsetFaceCommands(registry: CommandRegistry): void {
  registry.define({
    id: "offsetFace.create",
    title: "commands.offsetFace.create",
    params: object(shape),
    available: needsBody,
    run: async (ctx, raw) => {
      const p = raw as Given;
      const base = defaultDraft(facesOf(ctx, null, p.faces ?? []), p.tool);
      const draft: OffsetFaceDraft = { ...base, distance: p.distance ?? base.distance };
      return commit(startOffsetFace(hostFor(ctx), draft));
    },
  });

  registry.define({
    id: "offsetFace.edit",
    title: "commands.offsetFace.edit",
    params: object(editShape),
    available: needsOffsetFace,
    run: async (ctx, raw) => {
      const p = raw as Given & { feature: string };
      const id = p.feature;
      const feature = offsetFaceStep(ctx.store.getSnapshot(), id);
      if (!feature) fail("not_found", `The document has no offset face step "${id}".`, { id });
      const before = draftOf(feature);
      const draft: OffsetFaceDraft = {
        faces: p.faces !== undefined ? facesOf(ctx, id, p.faces) : before.faces,
        distance: p.distance ?? before.distance,
        tool: p.tool ?? before.tool,
      };
      const editor = editOffsetFace(hostFor(ctx), id);
      editor.set(draft);
      return commit(editor);
    },
  });
}
