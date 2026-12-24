// The commands of the remove step and its two tools: `remove.create` and `remove.edit` (the remove step), `body.delete` (Löschen) and `model.recomputeAll` (Alle berechnen),
// for the command interface, scripts and tests.
//
//   - remove.create / remove.edit use the same editor as the dialog, which previews the values through the engine and commits only after the preview
//     of exactly these values succeeded, so a command commits what the dialog would commit, or nothing (one undo step).
//   - body.delete takes the step that made each body, with everything that depends on it, out of the document as ONE undo step: the same work as
//     timeline.delete (model/timeline-edit.ts deleteSteps), found from the bodies instead of the steps. It never takes more bodies than it was
//     given: when a step made several bodies and not all of them are named (the maker of a body, or a split or copy that builds on it), it is refused
//     and names remove.create, which takes only the named ones out of the result. The question before the delete belongs to the dialog of the window, not to the command.
//   - model.recomputeAll sends the document again with noCache (the engine rebuilds every step) and lets go of what was held back (the steps that
//     ended the engine, a cancelled state); it changes no document and makes no undo step.
import { refusalMessage } from "../../document/expression-bindings.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { engineFailure, expectOk, needsNoOpenSketch } from "../../commands/common.ts";
import { array, object, optional, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { i18n } from "../../i18n/runtime.ts";
import { deleteSteps } from "../../model/timeline-edit.ts";
import { planBodyDelete } from "./delete.ts";
import type { RemoveEditor } from "./editor.ts";
import { removeStep } from "./feature.ts";
import { recomputeHostOf, summaryOf } from "./recompute.ts";
import { defaultDraft, editRemove, hostOf, startRemove } from "./start.ts";

const bodiesParam = array(string({ minLength: 1, description: "Id of a body." }), { minItems: 1 });

const createShape = { bodies: array(string({ minLength: 1, description: "Id of a body." }), { minItems: 1, description: "The bodies to take out of the result from this step on; each once. They are bodies that steps before it make and that no step before it ended." }) };
const editShape = { feature: string({ minLength: 1, description: "Id of the remove step." }), bodies: optional(bodiesParam) };
const deleteShape = {
  bodies: array(string({ minLength: 1, description: "Id of a body." }), {
    minItems: 1,
    description: "The bodies to delete. Each goes with the step that made it and with every later step that depends on it. Refused when such a step made other bodies too: use remove.create for those.",
  }),
};

function hostFor(ctx: CommandContext) {
  const t = () => i18n.getState().t;
  return hostOf(ctx.model, { step: (n) => t()("steps.remove.stepName", { n }) });
}

function needsBody(ctx: AvailabilityContext): true | Unavailable {
  const open = needsNoOpenSketch(ctx);
  if (open !== true) return open;
  return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: "The document has no body." };
}

function needsRemove(ctx: AvailabilityContext): true | Unavailable {
  const open = needsNoOpenSketch(ctx);
  if (open !== true) return open;
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "remove") ? true : { reason: "no_remove", message: "The document has no remove step." };
}

function needsStep(ctx: AvailabilityContext): true | Unavailable {
  const open = needsNoOpenSketch(ctx);
  if (open !== true) return open;
  return ctx.store.getSnapshot().timeline.length > 0 ? true : { reason: "no_step", message: "The document has no step to recompute." };
}

/** The bodies that a remove step at this place may take: made by steps before it, not ended by one of them. Named once each and known to the document. */
function bodiesFor(ctx: CommandContext, featureId: string | null, bodies: readonly string[]): string[] {
  const doc = ctx.store.getSnapshot();
  const known = new Set(doc.components.flatMap((c) => c.bodies.map((b) => b.id)));
  const offered = bodiesBefore(doc, featureId, ctx.store.activeComponent);
  const seen = new Set<string>();
  for (const [i, id] of bodies.entries()) {
    if (seen.has(id)) failParams([{ path: `bodies.${i}`, message: `The body "${id}" is named twice.`, code: "duplicate" }]);
    seen.add(id);
    if (!known.has(id)) fail("not_found", `The document has no body "${id}".`, { id });
    if (!offered.includes(id)) fail("refused", `The body "${id}" is not there at this place of the timeline: a later step makes it, or an earlier step already took it out of the result.`, { reason: "body_not_offered", id });
  }
  return [...bodies];
}

async function commit(editor: RemoveEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId };
}

export function defineRemoveCommands(registry: CommandRegistry): void {
  registry.define({
    id: "remove.create",
    title: "commands.remove.create",
    params: object(createShape),
    available: needsBody,
    run: async (ctx, p) => commit(startRemove(hostFor(ctx), defaultDraft(bodiesFor(ctx, null, p.bodies)))),
  });

  registry.define({
    id: "remove.edit",
    title: "commands.remove.edit",
    params: object(editShape),
    available: needsRemove,
    run: async (ctx, p) => {
      const feature = removeStep(ctx.store.getSnapshot(), p.feature);
      if (!feature) fail("not_found", `The document has no remove step "${p.feature}".`, { id: p.feature });
      const editor = editRemove(hostFor(ctx), p.feature);
      editor.set(defaultDraft(p.bodies !== undefined ? bodiesFor(ctx, p.feature, p.bodies) : feature.bodies));
      return commit(editor);
    },
  });

  registry.define({
    id: "body.delete",
    title: "commands.body.delete",
    params: object(deleteShape),
    available: needsBody,
    run: (ctx, p) => {
      const plan = planBodyDelete(ctx.store.getSnapshot(), p.bodies);
      switch (plan.kind) {
        case "none":
          return failParams([{ path: "bodies", message: "Name at least one body.", code: "required" }]);
        case "unknown":
          return fail("not_found", `The document has no body "${plan.body}".`, { id: plan.body });
        case "several":
          return fail(
            "refused",
            `The step "${plan.step}" made the bodies ${plan.stepBodies.map((b) => `"${b}"`).join(", ")}, and not all of them are named: deleting it would take the others too. ` +
              `Use remove.create with the bodies to take only the named ones out of the result.`,
            { reason: "step_makes_several_bodies", step: plan.step, stepBodies: plan.stepBodies, use: "remove.create" },
          );
        case "delete": {
          const result = deleteSteps(ctx.store, plan.steps);
          if (!result.ok) {
            const { refusal } = result;
            if (refusal.reason === "not_found") return fail("not_found", `The document has no step "${refusal.id}".`, { id: refusal.id });
            return fail("refused", `The bodies cannot be deleted: ${refusalMessage(refusal.refusal)}`, { reason: "formula_in_use", refusal: refusal.refusal });
          }
          const { impact } = result;
          return { bodies: plan.bodies, deleted: [...impact.requested, ...impact.dependents], ...impact };
        }
      }
    },
  });

  registry.define({
    id: "model.recomputeAll",
    title: "commands.model.recomputeAll",
    params: object({}),
    // Nothing of the document changes, so there is no undo step.
    undo: "none",
    available: needsStep,
    run: async (ctx) => {
      const host = recomputeHostOf(ctx.model);
      if (!host) return fail("unavailable", "This model has no engine side, so it cannot be recomputed.", { reason: "no_engine" });
      const result = await host.recomputeAll();
      if (result.kind === "failed") return engineFailure(result.error, "The engine did not answer, nothing was changed");
      if (result.kind === "superseded") {
        return fail("busy", "A newer state replaced the recomputation before the engine answered (a change, or an open sketch). Nothing was lost; try again.", { reason: "superseded" });
      }
      return summaryOf(result.value.message);
    },
  });
}
