// The commands of a part that comes from a file and stays the part of it: put a file in, take over a newer state of it, let go of it. What they do is in
// files/link-project.ts and link-project-run.ts. The file is chosen in the dialog of the desktop program; the page never names a path, and neither does a caller.
//
// Taking over answers with a step (TakeOverStep) instead of doing it: with "ready" the 3D view shows the new state, the report says what the document loses, and the
// caller has to call accept() or cancel(). That is why the command makes no undo step of its own: accept() does. The window claims the model preview for its list
// itself; for every other caller it is claimed here, so no dialog takes the preview away before the decision.
import type { InsertTarget } from "../files/insert-project-run.ts";
import { planDetach } from "../files/link-project.ts";
import { linkProject, takeOver, type TakeOverTarget } from "../files/link-project-run.ts";
import { LINK_COMMANDS, type LinkRefusal, type KnownStep, type OpenFileStep, type SourceFile, type TakeOverStep } from "../files/link-types.ts";
import { NAME_TEXT } from "./builtin-timeline.ts";
import { engineFailure, needsNoOpenSketch } from "./common.ts";
import { boolean, object, optional, string } from "./params.ts";
import { fail, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "./registry.ts";

/** The refusal in English, for logs and scripts; the window words it itself. */
function refusalText(refusal: LinkRefusal): string {
  switch (refusal.reason) {
    case "not_found":
      return `The document has no component "${refusal.id}".`;
    case "name":
      return `The name "${refusal.name}" cannot be used: ${NAME_TEXT[refusal.error]}`;
    case "depth":
      return `The components would lie ${refusal.actual} levels deep; ${refusal.allowed} are allowed.`;
    case "materials":
    case "appearances":
      return `The document would have ${refusal.actual} ${refusal.reason}; ${refusal.allowed} are allowed.`;
    case "lamps":
    case "lightGroups":
      return `The document would have ${refusal.actual} ${refusal.reason === "lamps" ? "lamps" : "light groups"}; ${refusal.allowed} are allowed.`;
    case "limit":
      return `The document would go beyond a limit of project files: ${refusal.limit.what} would be ${refusal.limit.actual}, allowed are ${refusal.limit.allowed}.`;
    case "invalid":
      return `The result is no valid document: ${refusal.problems.slice(0, 3).join(" ")}`;
    case "itself":
      return "The file is this very project.";
    case "circle":
      return `The file holds this project as a linked part${refusal.through.length > 0 ? ` (in ${refusal.through.map((f) => `"${f}"`).join(", ")})` : ""}.`;
    case "unsafe_name":
      return `The name of the file "${refusal.file}" cannot be stored in a link.`;
    case "too_many_links":
      return `The document would have ${refusal.actual} linked parts; ${refusal.allowed} are allowed.`;
    case "marker":
      return `The rollback marker stands before the part "${refusal.name}"; it has to go to the end first.`;
    case "not_linked":
      return `The component "${refusal.component}" is not linked to a file by this document.`;
    case "step_failed":
      return `The step "${refusal.step}" is built in the file and fails here: ${refusal.message}`;
  }
}

const answer = (refusal: LinkRefusal): never => fail(refusal.reason === "not_found" ? "not_found" : "refused", refusalText(refusal), { ...(refusal.reason === "not_found" ? { id: refusal.id } : {}), reason: refusal.reason, refusal });

const needsFiles = (ctx: AvailabilityContext): true | Unavailable =>
  ctx.workspace.files ? needsNoOpenSketch(ctx) : { reason: "needs_file_service", message: "Opening files is not available in this window (no file service)." };

function targetOf(ctx: CommandContext): TakeOverTarget & InsertTarget {
  const { meshes, sync } = ctx.model;
  if (!meshes || !sync) return fail("unavailable", "This model has no engine.", { reason: "needs_engine" });
  return { document: ctx.store, meshes, sync };
}

const pick = async (ctx: CommandContext): Promise<SourceFile | null> => (ctx.workspace.files ?? fail("unavailable", "No file service is available.", { reason: "needs_file_service" })).pickProject();

const linkedFiles = (ctx: CommandContext) => ctx.workspace.files?.linked ?? fail("unavailable", "Looking at the files of parts is not available in this window.", { reason: "needs_file_service" });

const needsLinked = (ctx: AvailabilityContext): true | Unavailable =>
  ctx.workspace.files?.linked ? true : { reason: "needs_file_service", message: "Looking at the files of parts is not available in this window." };

const component = string({ minLength: 1, description: "The id of the component the file is linked to." });

export function defineLinkCommands(registry: CommandRegistry): void {
  registry.define({
    id: LINK_COMMANDS.insert,
    title: "commands.linkedPart.insert",
    params: object({
      parent: optional(string({ minLength: 1, description: "The component the part lies in. Absent: the active one." })),
      name: optional(string({ description: "What the part is called here. Absent: the name of the file." })),
    }),
    available: needsFiles,
    run: async (ctx, p) => {
      const target = targetOf(ctx);
      const source = await pick(ctx);
      if (source === null) return { cancelled: true };
      const outcome = await linkProject(target, source, { parent: p.parent ?? ctx.store.activeComponent, name: p.name ?? source.file.replace(/\.[^.]*$/, "") });
      switch (outcome.kind) {
        case "done": {
          const { kind: _kind, ...done } = outcome;
          return { cancelled: false, ...done };
        }
        case "refused":
          return answer(outcome.refusal);
        case "failed":
          return engineFailure(outcome.error, "The file was not put in");
        case "cancelled":
          return { cancelled: true };
      }
    },
  });

  registry.define({
    id: LINK_COMMANDS.takeOver,
    title: "commands.linkedPart.takeOver",
    params: object({ component, known: optional(boolean({ description: "true: the file the link names is read. Absent: the user chooses the file." })) }),
    undo: "none",
    available: needsFiles,
    run: async (ctx, p): Promise<KnownStep> => {
      const target = targetOf(ctx);
      let source: SourceFile | null;
      if (p.known === true) {
        const known = await linkedFiles(ctx).readKnown(p.component);
        if (known === null) return { kind: "refused", refusal: { reason: "not_linked", component: p.component } };
        if (known.kind === "noFile") return known;
        source = known.kind === "read" ? known.source : null;
      } else source = await pick(ctx);
      if (source === null) return { kind: "cancelled" };
      const step = await takeOver(target, p.component, source);
      return ctx.source === "ui" ? step : claimed(ctx, step);
    },
  });

  registry.define({
    id: LINK_COMMANDS.look,
    title: "commands.linkedPart.look",
    params: object({}),
    undo: "none",
    available: needsLinked,
    run: async (ctx) => {
      const linked = linkedFiles(ctx);
      const outcome = await linked.look();
      return { outcome, parts: [...linked.getState().parts.values()] };
    },
  });

  registry.define({
    id: LINK_COMMANDS.openFile,
    title: "commands.linkedPart.openFile",
    params: object({ component }),
    undo: "none",
    // Like document.open: the file flow ends a running dialog or sketch itself before another document replaces this one.
    duringDialog: "run",
    available: needsLinked,
    run: async (ctx, p): Promise<OpenFileStep> => (await linkedFiles(ctx).openFile(p.component)) ?? { kind: "refused", refusal: { reason: "not_linked", component: p.component } },
  });

  registry.define({
    id: LINK_COMMANDS.detach,
    title: "commands.linkedPart.detach",
    params: object({ component }),
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const plan = planDetach(ctx.store.getSnapshot(), p.component);
      if (!plan.ok) return answer(plan.refusal);
      ctx.store.commit(plan.doc, plan.permit);
      return { stillLinked: plan.stillLinked };
    },
  });
}

/** The step with the model preview claimed until it is decided. */
function claimed(ctx: CommandContext, step: TakeOverStep): TakeOverStep {
  if (step.kind !== "ready") return step;
  const release = ctx.workspace.claimDialog("linkedPart");
  if (release === null) {
    step.cancel();
    return fail("busy", "Something else took the model while the file was read.", { reason: "preview_taken" });
  }
  return {
    kind: "ready",
    report: step.report,
    accept: () => {
      release();
      return step.accept();
    },
    cancel: () => {
      release();
      step.cancel();
    },
  };
}
