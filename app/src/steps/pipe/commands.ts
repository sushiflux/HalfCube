// The commands of the pipe step: `pipe.create` and `pipe.edit`, for the command interface, scripts and tests. They use the same editor as the
// dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command
// commits what the dialog would commit, or nothing (one undo step).
//
// The path is named by the caller as the document stores it (curves of sketches and edges of bodies in the order of the chain): a command never
// works one out from the geometry. Whether the curves join into one chain and whether the pipe is possible is the engine's answer when the step
// is previewed (reference_unsuitable, sweep_self_intersects, ...). A pipe consumes no sketch areas, so it hides no sketch.
import { expectOk, needsNoOpenSketch } from "../../commands/common.ts";
import { array, boolean, object, oneOf, optional, quantity, string } from "../../commands/params.ts";
import { fail, failParams, type CommandContext, type CommandRegistry } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { pipeWallLimit } from "../../document/kinds/pipe.ts";
import type { GeomRef, PipeFeature, Quantity } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { newComponentFor, newComponentParam } from "../common/new-component-param.ts";
import { geomRef } from "../construction-common/params.ts";
import { editPipeEditor, pipeContextOf, startPipeEditor } from "./pipe-start.ts";
import type { PipeEditor } from "./pipe-editor.ts";
import { PIPE_SECTIONS, PIPE_START } from "./pipe-form.ts";

const OPERATIONS = ["newBody", "join", "cut", "intersect"] as const;

interface Params {
  path?: GeomRef[];
  section?: PipeFeature["section"];
  sectionSize?: Quantity;
  hollow?: boolean;
  wall?: Quantity;
  operation?: (typeof OPERATIONS)[number];
  targets?: string[];
  feature?: string;
}

const contextOf = (ctx: CommandContext) => {
  const made = pipeContextOf(ctx.model, i18n.getState().t);
  if (!made) fail("refused", "This model has no engine side; a pipe cannot be previewed on it.", { reason: "no_engine_side" });
  return made;
};

/** The operation and its targets: a join takes exactly one body, cut and intersect one or more, newBody none. */
function choiceOf(ctx: CommandContext, featureId: string | null, p: Params, before: Pick<PipeFeature, "operation" | "body" | "moreTargets">): { operation: PipeFeature["operation"]; targets: string[] } {
  const operation = p.operation ?? before.operation;
  const kept = before.operation === "newBody" ? [] : [before.body, ...(before.moreTargets ?? [])];
  const targets = operation === "newBody" ? [] : (p.targets ?? kept);
  if (operation === "newBody" && p.targets !== undefined) failParams([{ path: "targets", message: "A new body has no target bodies.", code: "notAllowed" }]);
  if (operation !== "newBody") {
    if (targets.length === 0) failParams([{ path: "targets", message: `${operation} needs the body it works on in targets.`, code: "required" }]);
    if (operation === "join" && targets.length > 1) failParams([{ path: "targets", message: "A join changes exactly one body; name one.", code: "tooMany" }]);
    const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
    for (const id of targets) if (!offered.includes(id)) fail("refused", `The body "${id}" is not made by a step before this one.`, { reason: "target_not_before", id });
  }
  return { operation, targets };
}

/** Puts the parameters on top of the step so far and hands the result to the editor; the editor checks and previews it. */
function apply(ctx: CommandContext, editor: PipeEditor, featureId: string | null, p: Params): void {
  const base = editor.getValues().feature;
  const hollow = p.hollow ?? base.hollow;
  if (p.wall !== undefined && !hollow) failParams([{ path: "wall", message: "The wall belongs to a hollow pipe; set hollow to true or leave the wall out.", code: "notAllowed" }]);
  const section = p.section ?? base.section;
  const sectionSize = p.sectionSize ?? base.sectionSize;
  const wall = hollow ? (p.wall ?? base.wall ?? { value: PIPE_START.wallMm, unit: "mm" as const }) : undefined;
  if (wall && sectionSize.value > 0 && wall.value > 0 && !(wall.value < pipeWallLimit(section, sectionSize.value))) {
    failParams([{ path: "wall", message: `The wall must be less than ${pipeWallLimit(section, sectionSize.value)} mm for a ${section} section of ${sectionSize.value} mm.`, code: "tooLarge" }]);
  }
  const choice = choiceOf(ctx, featureId, p, base);
  const { wall: _wall, moreTargets: _more, ...rest } = base;
  editor.set({
    feature: { ...rest, path: p.path ?? base.path, section, sectionSize, hollow, ...(wall ? { wall } : {}), operation: choice.operation },
    targets: choice.targets,
  });
}

async function commit(editor: PipeEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, body: editor.getView().bodyId };
}

function shapeOf(forEdit: boolean) {
  const common = {
    path: optional(
      array(geomRef("curve", { description: "A link of the path: a sketch curve { kind: sketchCurve, sketch, curve } or a body edge { kind: bodyEdge, edge: { body, edge } }." }), {
        minItems: 1,
        description: "The path as a chain in order: every link joins the next at an end. The section stands where the path starts, centred on it.",
      }),
    ),
    section: optional(oneOf(PIPE_SECTIONS, { description: "Shape of the cross-section: circular (default), square or triangular (equilateral)." })),
    sectionSize: optional(quantity("length", { sign: "positive", description: "Size of the section: the diameter of a circle, the side of a square or a triangle (default 10 mm)." })),
    hollow: optional(boolean({ description: "A hollow pipe has a wall (default false)." })),
    wall: optional(
      quantity("length", {
        sign: "positive",
        description: "Hollow only: the wall thickness (default 1 mm); less than half of the size, for a triangular section less than size / (2 sqrt 3).",
      }),
    ),
    operation: optional(oneOf(OPERATIONS, { description: "newBody (default) makes a new body; join, cut and intersect work on the bodies in targets." })),
    targets: optional(array(string({ minLength: 1 }), { description: "The bodies of earlier steps a join (one), cut or intersect (one or more) works on." })),
  };
  return forEdit ? { feature: string({ minLength: 1, description: "Id of the pipe step." }), ...common } : common;
}

export function definePipeCommands(registry: CommandRegistry): void {
  registry.define({
    id: "pipe.create",
    title: "commands.pipe.create",
    params: object({ ...shapeOf(false), newComponent: newComponentParam }),
    available: needsNoOpenSketch,
    run: async (ctx, raw) => {
      const p = raw as Params & { newComponent?: string };
      const into = newComponentFor(ctx, p.newComponent, (p.operation ?? "newBody") === "newBody");
      if (p.path === undefined || p.path.length === 0) failParams([{ path: "path", message: "Name the path the pipe runs along (at least one curve or edge).", code: "required" }]);
      const editor = startPipeEditor(contextOf(ctx), p.path);
      apply(ctx, editor, null, p);
      return into(editor, commit);
    },
  });

  registry.define({
    id: "pipe.edit",
    title: "commands.pipe.edit",
    params: object(shapeOf(true)),
    available: (ctx) =>
      ctx.workspace.sketch ? needsNoOpenSketch(ctx) : ctx.store.getSnapshot().timeline.some((f) => f.type === "pipe") ? true : { reason: "no_pipe", message: "The document has no pipe step." },
    run: async (ctx, raw) => {
      const p = raw as Params;
      const id = p.feature!;
      const existing = ctx.store.getSnapshot().timeline.find((f) => f.id === id);
      if (!existing || existing.type !== "pipe") fail("not_found", `The document has no pipe step "${id}".`, { id });
      const editor = editPipeEditor(contextOf(ctx), id);
      apply(ctx, editor, id, p);
      return commit(editor);
    },
  });
}
