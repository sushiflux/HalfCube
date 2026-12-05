// The commands of the silhouette split step: `splitSilhouette.create` and `splitSilhouette.edit`, for the command interface, scripts and tests. They use
// the same editor as the dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded,
// so a command commits what the dialog would commit, or nothing (one undo step).
//
// The faces (or the body) and the direction are named by the caller as the document stores them: a command never works one out from the geometry.
// Whether the chosen faces have a silhouette line from that direction is the engine's answer when the step is previewed (silhouette_none).
import { needsNoOpenSketch } from "../../commands/common.ts";
import { array, object, optional, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import type { BodyFaceRef, GeomRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { checkedBody, checkedFaces, commitSplit } from "../split-common/command-checks.ts";
import { directionRef } from "../split-common/params.ts";
import { splitSilhouetteStep } from "./feature.ts";
import type { SplitSilhouetteDraft } from "./spec.ts";
import { defaultDraft, draftOf, editSplitSilhouette, hostOf, startSplitSilhouette } from "./start.ts";

const shape = {
  faces: optional(
    array(object({ body: string({ minLength: 1, description: "Id of the body." }), face: string({ minLength: 1, description: "Persistent face name, e.g. f2:side:c1." }) }), {
      minItems: 1,
      description: "The faces to split along their silhouette; all of one body. Not together with body.",
    }),
  ),
  body: optional(string({ minLength: 1, description: "Id of a body: every face of it that has a silhouette line from the direction is split. Not together with faces." })),
  direction: directionRef({ description: "The view direction: a plane (its normal), an axis, a straight edge or a sketch line." }),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the silhouette split step." }), faces: shape.faces, body: shape.body, direction: optional(shape.direction) };

function hostFor(ctx: CommandContext) {
  return hostOf(ctx.model, { step: (n) => i18n.getState().t("steps.splitSilhouette.stepName", { n }) });
}

function needsBody(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketch(ctx);
  return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: "The document has no body whose faces could be split." };
}

function needsStep(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketch(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "splitSilhouette") ? true : { reason: "no_splitSilhouette", message: "The document has no silhouette split step." };
}

interface Given {
  faces?: BodyFaceRef[];
  body?: string;
  direction?: GeomRef;
}

/** The values from the parameters, on top of the values before. */
function draftFrom(ctx: CommandContext, featureId: string | null, p: Given, before: SplitSilhouetteDraft): SplitSilhouetteDraft {
  if (p.faces !== undefined && p.body !== undefined) failParams([{ path: "body", message: "Give either faces or body, not both.", code: "notAllowed" }]);
  const direction = p.direction ?? before.direction;
  if (p.faces !== undefined) return { ...before, scope: "faces", faces: checkedFaces(ctx, featureId, p.faces, "A silhouette split"), direction };
  if (p.body !== undefined) return { ...before, scope: "body", body: checkedBody(ctx, featureId, p.body, "body"), direction };
  if (featureId === null) failParams([{ path: "faces", message: "Give the faces to split or a body.", code: "required" }]);
  return { ...before, direction };
}

export function defineSplitSilhouetteCommands(registry: CommandRegistry): void {
  registry.define({
    id: "splitSilhouette.create",
    title: "commands.splitSilhouette.create",
    params: object(shape),
    available: needsBody,
    run: async (ctx, raw) => {
      const draft = draftFrom(ctx, null, raw, defaultDraft());
      const out = await commitSplit(startSplitSilhouette(hostFor(ctx), draft));
      return { feature: out.feature, body: draft.scope === "body" ? draft.body : (draft.faces[0]?.body ?? null) };
    },
  });

  registry.define({
    id: "splitSilhouette.edit",
    title: "commands.splitSilhouette.edit",
    params: object(editShape),
    available: needsStep,
    run: async (ctx, raw) => {
      const p = raw as Given & { feature: string };
      const feature = splitSilhouetteStep(ctx.store.getSnapshot(), p.feature);
      if (!feature) fail("not_found", `The document has no silhouette split step "${p.feature}".`, { id: p.feature });
      const draft = draftFrom(ctx, feature.id, p, draftOf(feature));
      const editor = editSplitSilhouette(hostFor(ctx), feature.id);
      editor.set(draft);
      const out = await commitSplit(editor);
      return { feature: out.feature, body: draft.scope === "body" ? draft.body : (draft.faces[0]?.body ?? null) };
    },
  });
}
