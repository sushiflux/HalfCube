// Commands that edit the timeline: delete steps (with what depends on them), switch them off, move the rollback marker, and rename a step or a
// body. The menus of the timeline and the browser tree run the same commands, and so will the AI interface. Each call is one undo step.
// Deleting, switching off and moving the marker change what is built, so they wait until no sketch is open; a rename touches only a name.
import { refusalMessage } from "../document/expression-bindings.ts";
import { deleteSteps, renameBody, renameStep, rollTo, setSuppressed, type DeleteRefusal, type NameError, type RenameResult } from "../model/timeline-edit.ts";
import { needsNoOpenSketch } from "./common.ts";
import { array, object, optional, boolean, string } from "./params.ts";
import { fail, type CommandRegistry } from "./registry.ts";

const NAME_TEXT: Readonly<Record<NameError, string>> = {
  empty: "The name is empty.",
  tooLong: "The name is too long.",
  control: "The name has a line break or another control character.",
  duplicate: "Another one already has this name.",
};

function refusalAnswer(refusal: DeleteRefusal): never {
  if (refusal.reason === "not_found") return fail("not_found", `The document has no step "${refusal.id}".`, { id: refusal.id });
  return fail("refused", `The steps cannot be deleted: ${refusalMessage(refusal.refusal)}`, { reason: "formula_in_use", refusal: refusal.refusal });
}

function renameAnswer(r: RenameResult, what: "step" | "body"): { name: string; changed: boolean } {
  if (r.ok) return { name: r.name, changed: r.changed };
  if (r.reason === "not_found") return fail("not_found", `The document has no ${what} "${r.id}".`, { id: r.id });
  return fail("refused", `The name "${r.name}" cannot be used: ${NAME_TEXT[r.error]}`, { reason: `name_${r.error}`, name: r.name });
}

export function defineTimelineCommands(registry: CommandRegistry): void {
  registry.define({
    id: "timeline.delete",
    title: "commands.timeline.delete",
    params: object({ steps: array(string({ minLength: 1 }), { minItems: 1, description: "Ids of the steps to delete. Every later step that depends on them is deleted too, and so are the bodies they made." }) }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const result = deleteSteps(ctx.store, p.steps);
      if (!result.ok) return refusalAnswer(result.refusal);
      const { impact } = result;
      return { deleted: [...impact.requested, ...impact.dependents], ...impact };
    },
  });

  registry.define({
    id: "timeline.setSuppressed",
    title: "commands.timeline.setSuppressed",
    params: object({
      steps: array(string({ minLength: 1 }), { minItems: 1, description: "Ids of the steps to switch off or on." }),
      suppressed: boolean({ description: "true switches the steps off (the steps that need them are not built either), false switches them on again." }),
    }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const result = setSuppressed(ctx.store, p.steps, p.suppressed);
      if (!result.ok) return fail("not_found", `The document has no step "${result.id}".`, { id: result.id });
      return { steps: result.steps, suppressed: p.suppressed, changed: result.changed, alsoSuppressed: result.alsoSuppressed };
    },
  });

  registry.define({
    id: "timeline.rollTo",
    title: "commands.timeline.rollTo",
    params: object({ before: optional(string({ minLength: 1, description: "Id of the step the rollback marker goes before: this step and every step after it are not built. Absent: the marker goes to the end and every step is built." })) }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const result = rollTo(ctx.store, p.before ?? null);
      if (!result.ok) return fail("not_found", `The document has no step "${result.id}".`, { id: result.id });
      return { before: result.before, changed: result.changed };
    },
  });

  registry.define({
    id: "timeline.rename",
    title: "commands.timeline.rename",
    params: object({ step: string({ minLength: 1, description: "Id of the step." }), name: string({ description: "The new name; spaces at the ends are dropped. Unique among the steps, at most 64 characters." }) }),
    run: (ctx, p) => renameAnswer(renameStep(ctx.store, p.step, p.name), "step"),
  });

  registry.define({
    id: "body.rename",
    title: "commands.body.rename",
    params: object({ body: string({ minLength: 1, description: "Id of the body." }), name: string({ description: "The new name; spaces at the ends are dropped. Unique among the bodies, at most 64 characters." }) }),
    run: (ctx, p) => renameAnswer(renameBody(ctx.store, p.body, p.name), "body"),
  });
}
