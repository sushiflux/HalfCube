// The commands of the chamfer step: `chamfer.create` and `chamfer.edit`, for the command interface, scripts and tests. They use the same editor as the
// dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command commits
// what the dialog would commit, or nothing (one undo step).
//
// The edges are named by the caller as the document stores them (the body and the persistent edge name): a command never works one out from the
// geometry. Whether an edge exists at this place of the timeline and whether the chamfer can be built is the engine's answer when the step is
// previewed (reference_lost, reference_ambiguous, chamfer_failed, chamfer_chain_shared, ...). What a command checks itself is what needs no engine: the
// values of each kind, the one body of all the edges, an edge named in one set only.
import { expectOk } from "../../commands/common.ts";
import { array, boolean, object, oneOf, optional, quantity, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { BodyEdgeRef, ChamferSet, Quantity } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { needsNoOpenSketchFor } from "../primitive-common/availability.ts";
import type { ChamferDraft, ChamferEditor } from "./editor.ts";
import { chamferStep } from "./feature.ts";
import { CHAMFER_KINDS, MAX_CHAMFER_ANGLE_DEG, MIN_CHAMFER_MM, type ChamferKind } from "./spec.ts";
import { defaultSetDraft, draftOf, editChamfer, hostOf, START_ANGLE, START_DISTANCE2, startChamfer } from "./start.ts";
import type { ChamferSetDraft } from "./feature.ts";

const setShape = {
  edges: array(
    object({ body: string({ minLength: 1, description: "Id of the body." }), edge: string({ minLength: 1, description: "Persistent edge name, e.g. f2:end:l1." }) }),
    { minItems: 1, description: "The edges of this set, all of one body. The chamfer always follows the whole chain of edges that continue a given edge smoothly." },
  ),
  kind: optional(oneOf(CHAMFER_KINDS, { description: "equal (default): the same distance on both faces; twoDistances: distance on the first face of each edge and distance2 on the other; distanceAngle: distance on the first face and the chamfer face at angle to it." })),
  distance: optional(quantity("length", { sign: "positive", description: `The distance (default 10 mm), at least ${MIN_CHAMFER_MM} mm.` })),
  distance2: optional(quantity("length", { sign: "positive", description: `The distance on the second face (default 10 mm), only with the kind twoDistances.` })),
  angle: optional(quantity("angle", { sign: "positive", description: `The angle between the chamfer face and the first face (default 45 degrees), greater than 0 and less than ${MAX_CHAMFER_ANGLE_DEG}, only with the kind distanceAngle.` })),
  flip: optional(boolean({ description: "twoDistances and distanceAngle: the second face of every edge is taken as the first. The first face is the one whose persistent name sorts first." })),
};

const setsParam = array(object(setShape), { minItems: 1, description: "The sets of edges, each with its own kind and values. An edge belongs to one set only." });

const shape = { sets: setsParam };
const editShape = { feature: string({ minLength: 1, description: "Id of the chamfer step." }), sets: optional(setsParam) };

interface GivenSet {
  edges: BodyEdgeRef[];
  kind?: ChamferKind;
  distance?: Quantity;
  distance2?: Quantity;
  angle?: Quantity;
  flip?: boolean;
}

function hostFor(ctx: CommandContext) {
  const t = () => i18n.getState().t;
  return hostOf(ctx.model, { step: (n) => t()("steps.chamfer.stepName", { n }) });
}

function needsBody(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: "The document has no body to chamfer an edge of." };
}

function needsChamfer(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "chamfer") ? true : { reason: "no_chamfer", message: "The document has no chamfer step." };
}

/** The sets as drafts: the values of each kind checked against what the document and the engine accept, the missing ones at their start values (or the old set's). */
function draftsOf(ctx: CommandContext, featureId: string | null, given: readonly GivenSet[], old: readonly ChamferSet[]): ChamferSetDraft[] {
  const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
  const body = given[0]?.edges[0]?.body;
  const seen = new Set<string>();
  return given.map((g, i) => {
    const at = `sets.${i}`;
    const kind = g.kind ?? old[i]?.kind ?? "equal";
    const before = old[i];
    for (const [j, e] of g.edges.entries()) {
      if (e.body !== body) failParams([{ path: `${at}.edges.${j}.body`, message: `A chamfer takes edges of one body; "${e.body}" is not "${body}".`, code: "oneBody" }]);
      if (!offered.includes(e.body)) fail("not_found", `The document has no body "${e.body}" made by a step before this one.`, { id: e.body });
      const key = JSON.stringify([e.body, e.edge]);
      if (seen.has(key)) failParams([{ path: `${at}.edges.${j}.edge`, message: `The edge "${e.edge}" is named twice; an edge belongs to one set and is named once.`, code: "duplicate" }]);
      seen.add(key);
    }
    if (g.distance2 !== undefined && kind !== "twoDistances") failParams([{ path: `${at}.distance2`, message: "distance2 is only used with the kind twoDistances.", code: "notAllowed" }]);
    if (g.angle !== undefined && kind !== "distanceAngle") failParams([{ path: `${at}.angle`, message: "angle is only used with the kind distanceAngle.", code: "notAllowed" }]);
    if (g.flip === true && kind === "equal") failParams([{ path: `${at}.flip`, message: "An equal chamfer has no first face; flip is only used with twoDistances and distanceAngle.", code: "notAllowed" }]);
    const distance = g.distance ?? before?.distance ?? defaultSetDraft().distance;
    if (distance.unit === "mm" && distance.value < MIN_CHAMFER_MM) failParams([{ path: `${at}.distance`, message: `The distance must be at least ${MIN_CHAMFER_MM} mm.`, code: "tooShort" }]);
    const draft: ChamferSetDraft = { edges: g.edges.map((e) => ({ body: e.body, edge: e.edge })), kind, distance, flip: g.flip ?? (kind === "equal" ? false : before?.flip === true) };
    if (kind === "twoDistances") {
      const distance2 = g.distance2 ?? before?.distance2 ?? { ...START_DISTANCE2 };
      if (distance2.unit === "mm" && distance2.value < MIN_CHAMFER_MM) failParams([{ path: `${at}.distance2`, message: `The second distance must be at least ${MIN_CHAMFER_MM} mm.`, code: "tooShort" }]);
      draft.distance2 = distance2;
    }
    if (kind === "distanceAngle") {
      const angle = g.angle ?? before?.angle ?? { ...START_ANGLE };
      if (angle.unit === "deg" && !(angle.value > 0 && angle.value < MAX_CHAMFER_ANGLE_DEG)) failParams([{ path: `${at}.angle`, message: `The angle must be greater than 0 and less than ${MAX_CHAMFER_ANGLE_DEG} degrees.`, code: "angleRange" }]);
      draft.angle = angle;
    }
    return draft;
  });
}

async function commit(editor: ChamferEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId };
}

export function defineChamferCommands(registry: CommandRegistry): void {
  registry.define({
    id: "chamfer.create",
    title: "commands.chamfer.create",
    params: object(shape),
    available: needsBody,
    run: async (ctx, raw) => {
      const p = raw as { sets: GivenSet[] };
      const draft: ChamferDraft = { sets: draftsOf(ctx, null, p.sets, []) };
      return commit(startChamfer(hostFor(ctx), draft));
    },
  });

  registry.define({
    id: "chamfer.edit",
    title: "commands.chamfer.edit",
    params: object(editShape),
    available: needsChamfer,
    run: async (ctx, raw) => {
      const p = raw as { feature: string; sets?: GivenSet[] };
      const id = p.feature;
      const feature = chamferStep(ctx.store.getSnapshot(), id);
      if (!feature) fail("not_found", `The document has no chamfer step "${id}".`, { id });
      const draft: ChamferDraft = p.sets !== undefined ? { sets: draftsOf(ctx, id, p.sets, feature.sets) } : draftOf(feature);
      const editor = editChamfer(hostFor(ctx), id);
      editor.set(draft);
      return commit(editor);
    },
  });
}
