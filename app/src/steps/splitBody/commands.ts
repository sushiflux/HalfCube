// The commands of the split body step: `splitBody.create` and `splitBody.edit`, for the command interface, scripts and tests. They use the same editor
// as the dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command
// commits what the dialog would commit, or nothing (one undo step).
//
// The body and the tools are named by the caller as the document stores them (body ids; a plane as a reference of a kind a plane can be; a face by
// its body and persistent name): a command never works one out from the geometry. How many bodies the split makes is the engine's answer: the editor
// lists one body per further piece, and the result names them. Whether a tool cuts the body is the engine's answer too (split_misses).
import { needsNoOpenSketch } from "../../commands/common.ts";
import { array, boolean, object, optional, string } from "../../commands/params.ts";
import { fail, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import type { SplitTool } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { newComponentFor, newComponentParam } from "../common/new-component-param.ts";
import { checkedBody, checkedTools, commitSplit } from "../split-common/command-checks.ts";
import { splitTool } from "../split-common/params.ts";
import { splitBodyStep } from "./feature.ts";
import type { SplitBodyDraft } from "./spec.ts";
import { defaultDraft, draftOf, editSplitBody, hostOf, startSplitBody } from "./start.ts";

const tool = splitTool(["plane", "face", "body"], {
  description:
    'A tool: { "kind": "plane", "plane": <a plane reference> } (an origin plane, a construction plane or a planar face as an unbounded plane), { "kind": "face", "face": { "body", "face" } } (a face of a body, as far as it reaches unless extendTool), or { "kind": "body", "body": <id> } (the faces of another body).',
});

const shape = {
  body: string({ minLength: 1, description: "Id of the body to split. The first piece keeps this id; every further piece becomes a body of its own." }),
  tools: array(tool, { minItems: 1, description: "The tools, at least one. Pieces on the same side of every tool stay one body." }),
  extendTool: optional(boolean({ description: "true: a face tool that does not reach across the body is extended along its own surface. Default false." })),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the split body step." }), body: optional(shape.body), tools: optional(shape.tools), extendTool: shape.extendTool };

function hostFor(ctx: CommandContext) {
  const t = i18n.getState().t;
  return hostOf(ctx.model, { step: (n) => t("steps.splitBody.stepName", { n }), body: (n) => featureNames(t).body(n) });
}

function needsBody(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketch(ctx);
  return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: "The document has no body to split." };
}

function needsStep(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketch(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "splitBody") ? true : { reason: "no_splitBody", message: "The document has no split body step." };
}

interface Given {
  body?: string;
  tools?: SplitTool[];
  extendTool?: boolean;
}

function draftFrom(ctx: CommandContext, featureId: string | null, p: Given, before: SplitBodyDraft): SplitBodyDraft {
  const body = p.body !== undefined ? checkedBody(ctx, featureId, p.body, "body") : before.body;
  const tools = checkedTools(ctx, featureId, p.tools ?? before.tools, body);
  return { ...before, body, tools, extendTool: p.extendTool ?? before.extendTool };
}

export function defineSplitBodyCommands(registry: CommandRegistry): void {
  registry.define({
    id: "splitBody.create",
    title: "commands.splitBody.create",
    params: object({ ...shape, newComponent: newComponentParam }),
    available: needsBody,
    run: async (ctx, raw) => {
      const draft = draftFrom(ctx, null, raw, defaultDraft());
      const into = newComponentFor(ctx, (raw as { newComponent?: string }).newComponent, true);
      const out = await into(startSplitBody(hostFor(ctx), draft), commitSplit);
      return { feature: out.feature, body: draft.body, pieces: [draft.body, ...out.bodies], ...(out.component !== undefined ? { component: out.component } : {}) };
    },
  });

  registry.define({
    id: "splitBody.edit",
    title: "commands.splitBody.edit",
    params: object(editShape),
    available: needsStep,
    run: async (ctx, raw) => {
      const p = raw as Given & { feature: string };
      const feature = splitBodyStep(ctx.store.getSnapshot(), p.feature);
      if (!feature) fail("not_found", `The document has no split body step "${p.feature}".`, { id: p.feature });
      const draft = draftFrom(ctx, feature.id, p, draftOf(feature));
      const editor = editSplitBody(hostFor(ctx), feature.id);
      editor.set(draft);
      const out = await commitSplit(editor);
      return { feature: out.feature, body: draft.body, pieces: [draft.body, ...out.bodies] };
    },
  });
}
