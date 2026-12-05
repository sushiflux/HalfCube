// The commands of the split face step: `splitFace.create` and `splitFace.edit`, for the command interface, scripts and tests. They use the same editor
// as the dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command
// commits what the dialog would commit, or nothing (one undo step).
//
// The faces and the tool are named by the caller as the document stores them (the body and the persistent face names; a plane as a reference of a kind
// a plane can be; a face by its body and name; curves by their sketch and ids): a command never works one out from the geometry. Whether the tool
// crosses every face is the engine's answer when the step is previewed (split_misses).
import { needsNoOpenSketch } from "../../commands/common.ts";
import { array, object, optional, string } from "../../commands/params.ts";
import { fail, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import type { BodyFaceRef, SplitTool } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { checkedFaces, commitSplit } from "../split-common/command-checks.ts";
import { splitTool } from "../split-common/params.ts";
import { splitFaceStep } from "./feature.ts";
import type { SplitFaceDraft } from "./spec.ts";
import { defaultDraft, draftOf, editSplitFace, hostOf, startSplitFace } from "./start.ts";

const shape = {
  faces: array(
    object({ body: string({ minLength: 1, description: "Id of the body." }), face: string({ minLength: 1, description: "Persistent face name, e.g. f2:end." }) }),
    { minItems: 1, description: "The faces to split; all of one body. Only these faces are split; the body stays one solid and keeps its id." },
  ),
  tool: splitTool(["plane", "face", "curves"], {
    description:
      'The tool: { "kind": "plane", "plane": <a plane reference> } (unbounded), { "kind": "face", "face": { "body", "face" } } (as far as the face reaches, never extended), or { "kind": "curves", "sketch": <sketch id>, "curves": [<curve ids>], "project": "normal" | "along", "direction": <an axis, only with along> }.',
  }),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the split face step." }), faces: optional(shape.faces), tool: optional(shape.tool) };

function hostFor(ctx: CommandContext) {
  return hostOf(ctx.model, { step: (n) => i18n.getState().t("steps.splitFace.stepName", { n }) });
}

function needsBody(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketch(ctx);
  return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: "The document has no body whose faces could be split." };
}

function needsStep(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketch(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "splitFace") ? true : { reason: "no_splitFace", message: "The document has no split face step." };
}

interface Given {
  faces?: BodyFaceRef[];
  tool?: SplitTool;
}

/** The values from the parameters, on top of the values before. */
function draftFrom(ctx: CommandContext, featureId: string | null, p: Given, before: SplitFaceDraft): SplitFaceDraft {
  const faces = p.faces !== undefined ? checkedFaces(ctx, featureId, p.faces, "A face split") : before.faces;
  const tool = p.tool;
  if (!tool) return { ...before, faces };
  if (tool.kind === "curves") return { ...before, faces, toolKind: "curves", curves: { sketch: tool.sketch, curves: tool.curves }, project: tool.project, direction: tool.direction ?? null };
  if (tool.kind === "body") return fail("invalid_params", "A face split takes a plane, a face or curves as its tool.");
  return { ...before, faces, toolKind: "surface", surface: tool };
}

export function defineSplitFaceCommands(registry: CommandRegistry): void {
  registry.define({
    id: "splitFace.create",
    title: "commands.splitFace.create",
    params: object(shape),
    available: needsBody,
    run: async (ctx, raw) => {
      const draft = draftFrom(ctx, null, raw, defaultDraft());
      const out = await commitSplit(startSplitFace(hostFor(ctx), draft));
      return { feature: out.feature, body: draft.faces[0]?.body ?? null };
    },
  });

  registry.define({
    id: "splitFace.edit",
    title: "commands.splitFace.edit",
    params: object(editShape),
    available: needsStep,
    run: async (ctx, raw) => {
      const p = raw as Given & { feature: string };
      const feature = splitFaceStep(ctx.store.getSnapshot(), p.feature);
      if (!feature) fail("not_found", `The document has no split face step "${p.feature}".`, { id: p.feature });
      const draft = draftFrom(ctx, feature.id, p, draftOf(feature));
      const editor = editSplitFace(hostFor(ctx), feature.id);
      editor.set(draft);
      const out = await commitSplit(editor);
      return { feature: out.feature, body: draft.faces[0]?.body ?? null };
    },
  });
}
