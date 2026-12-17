// Commands that edit the timeline: delete steps (with what depends on them), switch them off, move the rollback marker, move steps to another
// place, group steps, and rename a step, a group or a body. The menus of the timeline and the browser tree run the same commands, and so will the
// AI interface. Each call is one undo step.
// Deleting, switching off, moving the marker and moving steps change what is built, so they wait until no sketch is open; a rename and the
// groups touch only names and order for the display.
import { refusalMessage } from "../document/expression-bindings.ts";
import { deleteSteps, moveSteps, renameBody, renameStep, rollTo, setSuppressed, type DeleteRefusal, type MoveRefusal, type NameError, type RenameResult } from "../model/timeline-edit.ts";
import { makeGroup, renameGroup, ungroup, type GroupRefusal } from "../model/timeline-groups.ts";
import { needsNoOpenSketch } from "./common.ts";
import { array, object, optional, boolean, string } from "./params.ts";
import { fail, type CommandRegistry } from "./registry.ts";

/** What is wrong with a name, for the answer of a command (the names of steps, groups, bodies and components share the rules). */
export const NAME_TEXT: Readonly<Record<NameError, string>> = {
  empty: "The name is empty.",
  tooLong: "The name is too long.",
  control: "The name has a line break or another control character.",
  duplicate: "Another one already has this name.",
};

function refusalAnswer(refusal: DeleteRefusal): never {
  if (refusal.reason === "not_found") return fail("not_found", `The document has no step "${refusal.id}".`, { id: refusal.id });
  return fail("refused", `The steps cannot be deleted: ${refusalMessage(refusal.refusal)}`, { reason: "formula_in_use", refusal: refusal.refusal });
}

const stepName = (ctxDoc: { timeline: readonly { id: string; name: string }[] }, id: string): string => ctxDoc.timeline.find((f) => f.id === id)?.name ?? id;

function moveRefusalAnswer(doc: { timeline: readonly { id: string; name: string }[] }, refusal: MoveRefusal): never {
  const n = (id: string) => `"${stepName(doc, id)}" (${id})`;
  switch (refusal.reason) {
    case "not_found":
      return fail("not_found", `The document has no step "${refusal.id}".`, { id: refusal.id });
    case "not_adjacent":
      return fail("refused", "The steps to move do not stand next to each other in the timeline; they move as one block.", { reason: refusal.reason, id: refusal.id });
    case "marker_not_at_end":
      return fail("refused", "The rollback marker is not at the end of the timeline; move it to the end (timeline.rollTo without before) before moving steps.", { reason: refusal.reason });
    case "needs_step":
      return fail("refused", `Step ${n(refusal.id)} builds on step ${n(refusal.blocker)} and cannot stand before it.`, { reason: refusal.reason, id: refusal.id, blocker: refusal.blocker });
    case "needed_by":
      return fail("refused", `Step ${n(refusal.blocker)} builds on step ${n(refusal.id)}, so ${n(refusal.id)} cannot stand after it.`, { reason: refusal.reason, id: refusal.id, blocker: refusal.blocker });
    case "leaves_group":
      return fail("refused", `Step ${n(refusal.id)} is in group "${refusal.group}"; moving it out of the group would split the group. Ungroup first (timeline.ungroup).`, { reason: refusal.reason, id: refusal.id, group: refusal.group });
    case "enters_group":
      return fail("refused", `The move would put step ${n(refusal.id)} between the steps of group "${refusal.group}"; the steps of a group stand next to each other.`, { reason: refusal.reason, id: refusal.id, group: refusal.group });
  }
}

function groupRefusalAnswer(doc: { timeline: readonly { id: string; name: string }[] }, refusal: GroupRefusal): never {
  switch (refusal.reason) {
    case "not_found":
      return fail("not_found", `The document has no step "${refusal.id}".`, { id: refusal.id });
    case "too_few":
      return fail("refused", "A group needs at least two steps.", { reason: refusal.reason });
    case "not_adjacent":
      return fail("refused", `Only steps that stand next to each other can be grouped: between "${stepName(doc, refusal.left)}" and "${stepName(doc, refusal.right)}" stands "${stepName(doc, refusal.between)}".`, { reason: refusal.reason, between: refusal.between });
    case "in_group":
      return fail("refused", `Step "${stepName(doc, refusal.id)}" is in group ${refusal.group} already; a group holds no group.`, { reason: refusal.reason, id: refusal.id, group: refusal.group });
    case "name":
      return fail("refused", `The name "${refusal.name}" cannot be used: ${NAME_TEXT[refusal.error]}`, { reason: `name_${refusal.error}`, name: refusal.name });
  }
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
    id: "timeline.move",
    title: "commands.timeline.move",
    params: object({
      steps: array(string({ minLength: 1 }), { minItems: 1, description: "Ids of the steps to move. They must stand next to each other in the timeline (see gather) and move as one block, keeping their order." }),
      before: optional(string({ minLength: 1, description: "Id of the step the block is put in front of. Absent: the block goes to the end of the timeline." })),
      gather: optional(boolean({ description: "true: the steps may stand apart, the move brings them together. Absent: steps that stand apart are refused." })),
    }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const result = moveSteps(ctx.store, p.steps, p.before ?? null, { gather: p.gather === true });
      if (!result.ok) return moveRefusalAnswer(ctx.store.getSnapshot(), result.refusal);
      return { steps: p.steps, before: p.before ?? null, changed: result.changed, firstChanged: result.firstChanged };
    },
  });

  registry.define({
    id: "timeline.group",
    title: "commands.timeline.group",
    params: object({
      steps: array(string({ minLength: 1 }), { minItems: 2, description: "Ids of the steps to group: at least two, standing next to each other in the timeline, none of them in a group already." }),
      name: optional(string({ description: "The name of the group; spaces at the ends are dropped. Unique among the steps and groups, at most 64 characters. Absent: Group1, Group2 ..." })),
    }),
    run: (ctx, p) => {
      const result = makeGroup(ctx.store, p.steps, p.name === undefined ? {} : { name: p.name });
      if (!result.ok) return groupRefusalAnswer(ctx.store.getSnapshot(), result.refusal);
      return { group: result.group.id, name: result.group.name, steps: result.group.steps };
    },
  });

  registry.define({
    id: "timeline.renameGroup",
    title: "commands.timeline.renameGroup",
    params: object({ group: string({ minLength: 1, description: "Id of the group." }), name: string({ description: "The new name; spaces at the ends are dropped. Unique among the steps and groups, at most 64 characters." }) }),
    run: (ctx, p) => {
      const r = renameGroup(ctx.store, p.group, p.name);
      if (r.ok) return { name: r.name, changed: r.changed };
      if (r.reason === "not_found") return fail("not_found", `The document has no group "${r.id}".`, { id: r.id });
      return fail("refused", `The name "${r.name}" cannot be used: ${NAME_TEXT[r.error]}`, { reason: `name_${r.error}`, name: r.name });
    },
  });

  registry.define({
    id: "timeline.ungroup",
    title: "commands.timeline.ungroup",
    params: object({ group: string({ minLength: 1, description: "Id of the group to take apart. Its steps stay exactly as they are." }) }),
    run: (ctx, p) => {
      const r = ungroup(ctx.store, p.group);
      if (!r.ok) return fail("not_found", `The document has no group "${r.id}".`, { id: r.id });
      return { name: r.name, steps: r.steps };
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
