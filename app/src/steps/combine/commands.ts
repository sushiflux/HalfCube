// The commands of the combine step: `combine.create` and `combine.edit`, for the command interface, scripts and tests. They use the same editor as
// the dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command
// commits what the dialog would commit, or nothing (one undo step).
//
// The bodies are named by the caller as the document stores them (their ids): a command never works one out from the geometry. Whether the cut
// reaches, the join touches, the intersection is empty is the engine's answer when the step is previewed (cut_misses, join_disjoint, ...).
import { expectOk } from "../../commands/common.ts";
import { array, boolean, object, oneOf, optional, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { bodiesBefore, endedBeforeStep } from "../../document/extrude-input.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { needsNoOpenSketchFor } from "../primitive-common/availability.ts";
import type { CombineDraft, CombineEditor } from "./editor.ts";
import { combineStep } from "./feature.ts";
import { COMBINE_OPERATIONS } from "./spec.ts";
import { defaultDraft, draftOf, editCombine, hostOf, startCombine } from "./start.ts";

const shape = {
  target: string({ minLength: 1, description: "Id of the body that is changed; it keeps its id." }),
  tools: array(string({ minLength: 1 }), { minItems: 1, description: "The bodies that are joined to, cut from or intersected with the target, applied one after the other in this order. Each once, none the target." }),
  operation: optional(oneOf(COMBINE_OPERATIONS, { description: "join (default) fuses the tools into the target, cut removes them from it, intersect keeps only what the target has in common with every tool." })),
  keepTools: optional(boolean({ description: "true: the tools stay as bodies of their own. false (default): they end with this step." })),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the combine step." }), target: optional(shape.target), tools: optional(shape.tools), operation: shape.operation, keepTools: shape.keepTools };

function hostFor(ctx: CommandContext) {
  const t = () => i18n.getState().t;
  return hostOf(ctx.model, { step: (n) => t()("steps.combine.stepName", { n }) });
}

function needsTwoBodies(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return bodiesBefore(ctx.store.getSnapshot(), null).length >= 2 ? true : { reason: "no_bodies", message: "The document has fewer than two bodies to combine." };
}

function needsCombine(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "combine") ? true : { reason: "no_combine", message: "The document has no combine step." };
}

interface Given {
  target?: string;
  tools?: string[];
  operation?: (typeof COMBINE_OPERATIONS)[number];
  keepTools?: boolean;
}

/** Refuses a body the step cannot use at its place of the timeline, and says why exactly. */
function requireOffered(doc: HalfCubeDocument, featureId: string | null, body: string, path: string): void {
  if (!doc.components.some((c) => c.bodies.some((b) => b.id === body))) fail("not_found", `The document has no body "${body}".`, { id: body });
  if (bodiesBefore(doc, featureId).includes(body)) return;
  const by = endedBeforeStep(doc, featureId, body);
  if (by !== undefined) fail("refused", `The body "${body}" (${path}) was ended by the step "${by}" before this one; there is nothing left of it to combine.`, { reason: "body_ended", id: body, step: by });
  fail("refused", `The body "${body}" (${path}) is not made by a step before this one.`, { reason: "body_not_before", id: body });
}

/** The values of a command checked the way the dialog keeps them: bodies of earlier steps, each once, the target never a tool. */
function checked(ctx: CommandContext, featureId: string | null, d: CombineDraft): CombineDraft {
  const doc = ctx.store.getSnapshot();
  if (d.target === null) return failParams([{ path: "target", message: "Name the target body.", code: "required" }]);
  if (d.tools.length === 0) failParams([{ path: "tools", message: "Name at least one tool body.", code: "required" }]);
  requireOffered(doc, featureId, d.target, "target");
  const seen = new Set<string>();
  for (const [i, tool] of d.tools.entries()) {
    if (tool === d.target) failParams([{ path: `tools.${i}`, message: `The body "${tool}" is the target; a body cannot be combined with itself.`, code: "isTarget" }]);
    if (seen.has(tool)) failParams([{ path: `tools.${i}`, message: `The body "${tool}" is named twice.`, code: "duplicate" }]);
    seen.add(tool);
    requireOffered(doc, featureId, tool, `tools[${i}]`);
  }
  return d;
}

async function commit(editor: CombineEditor, target: string | null) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, target };
}

export function defineCombineCommands(registry: CommandRegistry): void {
  registry.define({
    id: "combine.create",
    title: "commands.combine.create",
    params: object(shape),
    available: needsTwoBodies,
    run: async (ctx, raw) => {
      const p = raw as Required<Pick<Given, "target" | "tools">> & Given;
      const base = defaultDraft();
      const draft = checked(ctx, null, { target: p.target, tools: p.tools, operation: p.operation ?? base.operation, keepTools: p.keepTools ?? base.keepTools });
      return commit(startCombine(hostFor(ctx), draft), draft.target);
    },
  });

  registry.define({
    id: "combine.edit",
    title: "commands.combine.edit",
    params: object(editShape),
    available: needsCombine,
    run: async (ctx, raw) => {
      const p = raw as Given & { feature: string };
      const id = p.feature;
      const feature = combineStep(ctx.store.getSnapshot(), id);
      if (!feature) fail("not_found", `The document has no combine step "${id}".`, { id });
      const before = draftOf(feature);
      const draft = checked(ctx, id, {
        target: p.target ?? before.target,
        tools: p.tools ?? before.tools,
        operation: p.operation ?? before.operation,
        keepTools: p.keepTools ?? before.keepTools,
      });
      const editor = editCombine(hostFor(ctx), id);
      editor.set(draft);
      return commit(editor, draft.target);
    },
  });
}
