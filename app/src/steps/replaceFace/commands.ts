// The commands of the replace face step: `replaceFace.create` and `replaceFace.edit`, for the command interface, scripts and tests. They use the same
// editor as the dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a
// command commits what the dialog would commit, or nothing (one undo step).
//
// The faces and the target are named by the caller as the document stores them (the body and the persistent face name; a reference of a kind a plane
// can be: a face of a body of any surface, an origin plane, a construction plane): a command never works one out from the geometry. Whether they
// exist at this place of the timeline and whether the target covers the faces is the engine's answer when the step is previewed (reference_lost,
// replace_face_misses, replace_face_unsupported, ...).
import { expectOk } from "../../commands/common.ts";
import { array, object, optional, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { BodyFaceRef, GeomRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { geomRef } from "../construction-common/params.ts";
import { needsNoOpenSketchFor } from "../primitive-common/availability.ts";
import type { ReplaceFaceDraft, ReplaceFaceEditor } from "./editor.ts";
import { replaceFaceStep } from "./feature.ts";
import { defaultDraft, draftOf, editReplaceFace, hostOf, startReplaceFace } from "./start.ts";

const shape = {
  faces: array(
    object({ body: string({ minLength: 1, description: "Id of the body." }), face: string({ minLength: 1, description: "Persistent face name, e.g. f2:end." }) }),
    { minItems: 1, description: "The planar faces to replace; all of one body." },
  ),
  target: geomRef("plane", {
    description: "The target that replaces the faces: a face of a body (bodyFace, its own surface, planar or not), an origin plane or a construction plane.",
  }),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the replace face step." }), faces: optional(shape.faces), target: optional(shape.target) };

function hostFor(ctx: CommandContext) {
  return hostOf(ctx.model, { step: (n) => i18n.getState().t("steps.replaceFace.stepName", { n }) });
}

function needsBody(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: "The document has no body whose faces could be replaced." };
}

function needsReplaceFace(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "replaceFace") ? true : { reason: "no_replace_face", message: "The document has no replace face step." };
}

interface Given {
  faces?: BodyFaceRef[];
  target?: GeomRef;
}

/** The faces of one body that an earlier step makes, each once. */
function facesOf(ctx: CommandContext, featureId: string | null, faces: readonly BodyFaceRef[]): BodyFaceRef[] {
  const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
  const first = faces[0];
  if (!first) failParams([{ path: "faces", message: "Name at least one face.", code: "required" }]);
  faces.forEach((f, i) => {
    if (f.body !== first.body) failParams([{ path: `faces.${i}.body`, message: `A replace takes faces of one body; "${f.body}" is not "${first.body}".`, code: "oneBody" }]);
    if (!offered.includes(f.body)) fail("not_found", `The document has no body "${f.body}" made by a step before this one.`, { id: f.body });
  });
  const seen = new Set<string>();
  for (const [i, f] of faces.entries()) {
    if (seen.has(f.face)) failParams([{ path: `faces.${i}.face`, message: `The face "${f.face}" is named twice.`, code: "duplicate" }]);
    seen.add(f.face);
  }
  return faces.map((f) => ({ body: f.body, face: f.face }));
}

async function commit(editor: ReplaceFaceEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, body: editor.bodyId };
}

export function defineReplaceFaceCommands(registry: CommandRegistry): void {
  registry.define({
    id: "replaceFace.create",
    title: "commands.replaceFace.create",
    params: object(shape),
    available: needsBody,
    run: async (ctx, raw) => {
      const p = raw as Given;
      return commit(startReplaceFace(hostFor(ctx), defaultDraft(facesOf(ctx, null, p.faces ?? []), p.target ?? null)));
    },
  });

  registry.define({
    id: "replaceFace.edit",
    title: "commands.replaceFace.edit",
    params: object(editShape),
    available: needsReplaceFace,
    run: async (ctx, raw) => {
      const p = raw as Given & { feature: string };
      const id = p.feature;
      const feature = replaceFaceStep(ctx.store.getSnapshot(), id);
      if (!feature) fail("not_found", `The document has no replace face step "${id}".`, { id });
      const before = draftOf(feature);
      const draft: ReplaceFaceDraft = {
        faces: p.faces !== undefined ? facesOf(ctx, id, p.faces) : before.faces,
        target: p.target ?? before.target,
      };
      const editor = editReplaceFace(hostFor(ctx), id);
      editor.set(draft);
      return commit(editor);
    },
  });
}
