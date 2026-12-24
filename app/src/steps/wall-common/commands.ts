// The commands of the wall steps: `<kind>.create` and `<kind>.edit` for rib and web, for the command interface, scripts and tests. They use the same
// editor as the dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command
// commits what the dialog would commit, or nothing.
//
// The curves are named by the caller (curves of one sketch by their ids, edges of bodies by body id and persistent name); a command never works them
// out from the view. The body is named too; without
// one the first body an earlier step made is taken (the usual case has just one).
import { expectOk, needsNoOpenSketch } from "../../commands/common.ts";
import { array, object, oneOf, optional, quantity, string, boolean, type Shape } from "../../commands/params.ts";
import { fail, failParams, type CommandContext, type CommandRegistry } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { GeomRef, Quantity } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import type { WallDraft, WallEditor } from "./editor.ts";
import { wallStep } from "./feature.ts";
import { WALL_DIRECTIONS, WALL_SIDES, type WallDirection, type WallSide, type WallType } from "./spec.ts";
import { defaultDraft, draftOf, editWall, hostOf, startWall } from "./start.ts";

interface Params {
  sketch?: string;
  curves?: string[];
  edges?: { body: string; edge: string }[];
  body?: string;
  thickness?: Quantity;
  side?: WallSide;
  direction?: WallDirection;
  depth?: Quantity;
  unlimitedDepth?: boolean;
  feature?: string;
}

const hostFor = (ctx: CommandContext) => hostOf(ctx.model, { step: (kind, n) => i18n.getState().t(`steps.${kind}.stepName`, { n }) });

/**
 * The curve references the parameters name: the curves of a sketch (sketch and curves) and the edges of bodies (edges), the sketch curves first.
 * What is not named stays as it is in an edit (so edges can be changed without naming the sketch curves again, and the other way round); a new step
 * needs at least one of the two. The bodies of the edges must come from steps before this one; whether the edge exists and the curves make a chain is
 * the engine's answer when the step is previewed.
 */
function curvesOf(ctx: CommandContext, featureId: string | null, p: Params, before: readonly GeomRef[] | null): readonly GeomRef[] {
  if ((p.sketch === undefined) !== (p.curves === undefined)) {
    return failParams([{ path: p.sketch === undefined ? "sketch" : "curves", message: "Give both: sketch (the id of the sketch step) and curves (at least one curve id of it).", code: "required" }]);
  }
  const keep = (kind: GeomRef["kind"]): GeomRef[] => (before ?? []).filter((g) => g.kind === kind);
  const sketch = p.sketch;
  const sketchPart: GeomRef[] = sketch !== undefined && p.curves !== undefined ? p.curves.map((curve): GeomRef => ({ kind: "sketchCurve", sketch, curve })) : keep("sketchCurve");
  let edgePart: GeomRef[] = keep("bodyEdge");
  if (p.edges !== undefined) {
    const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
    const seen = new Set<string>();
    edgePart = p.edges.map((e, i): GeomRef => {
      if (!offered.includes(e.body)) {
        return failParams([{ path: `edges[${i}].body`, message: `The body "${e.body}" is not made by a step before this one, so its edge "${e.edge}" cannot be a curve of the wall.`, code: "target_not_before" }]);
      }
      const key = JSON.stringify([e.body, e.edge]);
      if (seen.has(key)) return failParams([{ path: `edges[${i}]`, message: `The edge "${e.edge}" of body "${e.body}" is named twice.`, code: "duplicate" }]);
      seen.add(key);
      return { kind: "bodyEdge", edge: { body: e.body, edge: e.edge } };
    });
  }
  const all = [...sketchPart, ...edgePart];
  if (all.length === 0) {
    return failParams([
      {
        path: before ? "edges" : "curves",
        message: before ? "A wall needs at least one curve; the edit would leave none." : "Name the curves the wall runs along: sketch (the id of the sketch step) and curves (their ids), and/or edges (body and persistent name of body edges).",
        code: "required",
      },
    ]);
  }
  return all;
}

/** The body the wall is joined to: the one named, else (for a new step) the first one an earlier step made. */
function bodyOf(ctx: CommandContext, featureId: string | null, p: Params, before: string | null): string {
  const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
  const body = p.body ?? before ?? offered[0];
  if (body === undefined) return fail("refused", "The document has no body a wall could be joined to.", { reason: "no_body" });
  if (!offered.includes(body)) return fail("refused", `The body "${body}" is not made by a step before this one.`, { reason: "target_not_before", id: body });
  return body;
}

function depthOf(p: Params, before: Quantity | undefined): Quantity | undefined {
  if (p.unlimitedDepth === true && p.depth !== undefined) failParams([{ path: "depth", message: "Give a depth or unlimitedDepth, not both.", code: "notAllowed" }]);
  return p.unlimitedDepth === true ? undefined : (p.depth ?? before);
}

async function commit(editor: WallEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId };
}

function shapeOf(type: WallType, forEdit: boolean): Shape {
  const wall = type === "rib" ? "the rib" : "the web";
  const common: Shape = {
    sketch: optional(string({ minLength: 1, description: `Id of the sketch step whose curves ${wall} runs along (needed with curves).` })),
    curves: optional(array(string({ minLength: 1 }), { minItems: 1, description: `Ids of the open curves of that sketch${type === "rib" ? ", a chain" : ""} (lines, arcs, splines, conics).` })),
    edges: optional(
      array(object({ body: string({ minLength: 1, description: "Id of the body." }), edge: string({ minLength: 1, description: "Persistent name of the edge, as the engine names it." }) }), {
        description: `Edges of bodies ${wall} runs along as well (body id and persistent name), in any order; they may be mixed with the curves of the sketch.${forEdit ? " An edit that names edges replaces the edges of the step; leave them out to keep them, give an empty list to remove them." : ""}`,
      }),
    ),
    body: optional(string({ minLength: 1, description: `Id of the body ${wall} is joined to (default: the first body an earlier step made).` })),
    thickness: optional(quantity("length", { sign: "positive", description: "Thickness of the wall (default 10 mm); with side symmetric the total thickness." })),
    side: optional(oneOf(WALL_SIDES, { description: "symmetric (default): the thickness lies half on each side. one, other: on one side (direction inPlane: across the sketch plane, one along the sketch normal; direction normal: sideways, one on the left of the curves)." })),
    direction: optional(oneOf(WALL_DIRECTIONS, { description: "inPlane (default): the wall grows in the sketch plane from the curves until the body closes it in. normal: along the sketch normal until it meets the body." })),
    depth: optional(quantity("length", { sign: "positive", description: "How far the wall reaches from the curves; absent: until it meets the body." })),
    unlimitedDepth: optional(boolean({ description: "An edit: take the depth away, the wall grows until it meets the body again." })),
  };
  return forEdit ? { feature: string({ minLength: 1, description: `Id of the ${type} step.` }), ...common } : common;
}

export function defineWallCommands(type: WallType) {
  return (registry: CommandRegistry): void => {
    registry.define({
      id: `${type}.create`,
      title: `commands.${type}.create`,
      params: object(shapeOf(type, false)),
      available: needsNoOpenSketch,
      run: async (ctx, raw) => {
        const p = raw as Params;
        const base = defaultDraft(curvesOf(ctx, null, p, null), bodyOf(ctx, null, p, null));
        const depth = depthOf(p, undefined);
        const draft: WallDraft = { ...base, thickness: p.thickness ?? base.thickness, side: p.side ?? base.side, direction: p.direction ?? base.direction, ...(depth ? { depth } : {}) };
        return commit(startWall(hostFor(ctx), type, draft));
      },
    });

    registry.define({
      id: `${type}.edit`,
      title: `commands.${type}.edit`,
      params: object(shapeOf(type, true)),
      available: (ctx) =>
        ctx.workspace.sketch ? needsNoOpenSketch(ctx) : ctx.store.getSnapshot().timeline.some((f) => f.type === type) ? true : { reason: `no_${type}`, message: `The document has no ${type} step.` },
      run: async (ctx, raw) => {
        const p = raw as Params;
        const id = p.feature!;
        const feature = wallStep(ctx.store.getSnapshot(), id);
        if (!feature || feature.type !== type) fail("not_found", `The document has no ${type} step "${id}".`, { id });
        const before = draftOf(feature);
        const depth = depthOf(p, before.depth);
        const draft: WallDraft = {
          curves: curvesOf(ctx, id, p, before.curves),
          body: bodyOf(ctx, id, p, before.body),
          thickness: p.thickness ?? before.thickness,
          side: p.side ?? before.side,
          direction: p.direction ?? before.direction,
          ...(depth ? { depth } : {}),
        };
        const editor = editWall(hostFor(ctx), id);
        editor.set(draft);
        return commit(editor);
      },
    });
  };
}
