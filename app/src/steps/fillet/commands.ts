// The commands of the fillet step: `fillet.create` and `fillet.edit`, for the command interface, scripts and tests. They use the same editor as the
// dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command commits what
// the dialog would commit, or nothing (one undo step).
//
// The edges are named by the caller as the document stores them (the body and the persistent edge name): a command never works one out from the
// geometry. Whether an edge exists at this place of the timeline and whether the fillet can be built is the engine's answer when the step is previewed
// (reference_lost, reference_ambiguous, fillet_failed, fillet_sets_failed, fillet_chain_shared, fillet_loop_radius, fillet_edge_unsuitable). What a
// command checks itself is what needs no engine: the radii and the support points, the one body of all the edges, an edge named in one set only.
import { expectOk } from "../../commands/common.ts";
import { array, number, object, oneOf, optional, quantity, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { BodyEdgeRef, FilletSet, FilletVariableRadius, Quantity } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { needsNoOpenSketchFor } from "../primitive-common/availability.ts";
import type { FilletDraft, FilletEditor } from "./editor.ts";
import { filletStep, modeOf, type FilletSetDraft } from "./feature.ts";
import { MIN_FILLET_RADIUS_MM, RADIUS_MODES, type RadiusMode } from "./spec.ts";
import { defaultSetDraft, draftOf, editFillet, hostOf, startFillet } from "./start.ts";

const radiusParam = (description: string) => quantity("length", { sign: "positive", description });

const setShape = {
  edges: array(
    object({ body: string({ minLength: 1, description: "Id of the body." }), edge: string({ minLength: 1, description: "Persistent edge name, e.g. f2:end:l1." }) }),
    {
      minItems: 1,
      description:
        "The edges of this set, all of one body. The fillet always rounds the whole chain of edges that continue a given edge smoothly; a chain belongs to one set.",
    },
  ),
  radius: optional(
    radiusParam(
      `The radius (default 10 mm), at least ${MIN_FILLET_RADIUS_MM} mm: of the whole chain (constant), at its start (linear), at both ends unless a point lies there (points).`,
    ),
  ),
  course: optional(
    oneOf(RADIUS_MODES, {
      description:
        "How the radius runs along the chain: constant (one radius), linear (radius at the start, end at the end), points (support points). Default: linear with end, points with points, else the course the set had (a new set: constant).",
    }),
  ),
  end: optional(radiusParam("linear: the radius at the end of the chain (default 10 mm). The chain starts where the first named edge of the set starts (its curve direction).")),
  points: optional(
    array(
      object({
        at: number({ min: 0, max: 1, description: "Where along the chain, by length: 0 its start, 1 its end." }),
        radius: radiusParam(`The radius at that place, at least ${MIN_FILLET_RADIUS_MM} mm.`),
      }),
      { minItems: 1, description: "points: the support points in increasing order of at, each at once. On a closed chain the radius at 0 and at 1 must be the same." },
    ),
  ),
};

const setsParam = array(object(setShape), { minItems: 1, description: "The sets of edges, each with its own radius. An edge (and its chain) belongs to one set only." });

const shape = { sets: setsParam };
const editShape = { feature: string({ minLength: 1, description: "Id of the fillet step." }), sets: optional(setsParam) };

interface GivenSet {
  edges: BodyEdgeRef[];
  radius?: Quantity;
  course?: RadiusMode;
  end?: Quantity;
  points?: { at: number; radius: Quantity }[];
}

function hostFor(ctx: CommandContext) {
  const t = () => i18n.getState().t;
  return hostOf(ctx.model, { step: (n) => t()("steps.fillet.stepName", { n }) });
}

function needsBody(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: "The document has no body to round an edge of." };
}

function needsFillet(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "fillet") ? true : { reason: "no_fillet", message: "The document has no fillet step." };
}

/** A radius as the engine takes it: at least the smallest radius. */
function checkedRadius(path: string, q: Quantity, what: string): Quantity {
  if (!(q.value >= MIN_FILLET_RADIUS_MM)) failParams([{ path, message: `${what} must be at least ${MIN_FILLET_RADIUS_MM} mm; got ${q.value} mm.`, code: "tooSmall" }]);
  return q;
}

/** The course of a given set: what it says, what its values say, or what the set had before. */
function courseOf(g: GivenSet, at: string, before: FilletSet | undefined): RadiusMode {
  if (g.end !== undefined && g.points !== undefined) failParams([{ path: `${at}.points`, message: "Give end (linear) or points, not both.", code: "notAllowed" }]);
  const course = g.course ?? (g.end !== undefined ? "linear" : g.points !== undefined ? "points" : before ? modeOf(before) : "constant");
  if (g.end !== undefined && course !== "linear") failParams([{ path: `${at}.end`, message: "end is only used with the course linear.", code: "notAllowed" }]);
  if (g.points !== undefined && course !== "points") failParams([{ path: `${at}.points`, message: "points are only used with the course points.", code: "notAllowed" }]);
  return course;
}

/** The variable radius of a set for its course: the given values, else the old set's, else the start values. */
function variableOf(g: GivenSet, at: string, course: RadiusMode, radius: Quantity, before: FilletSet | undefined): FilletVariableRadius | undefined {
  if (course === "constant") return undefined;
  const old = before?.variable;
  if (course === "linear") {
    const end = g.end ?? (old?.kind === "linear" ? old.end : defaultSetDraft().radius);
    return { kind: "linear", end: checkedRadius(`${at}.end`, end, "The end radius") };
  }
  const points = g.points ?? (old?.kind === "points" ? old.points : [{ at: 0.5, radius }]);
  points.forEach((p, k) => {
    checkedRadius(`${at}.points.${k}.radius`, p.radius, `The radius of point ${k + 1}`);
    if (k > 0 && !(p.at > points[k - 1]!.at)) failParams([{ path: `${at}.points.${k}.at`, message: `Point ${k + 1} must lie after point ${k} (at ${points[k - 1]!.at}).`, code: "order" }]);
  });
  return { kind: "points", points: points.map((p) => ({ at: p.at, radius: p.radius })) };
}

/** The sets as drafts: the values checked against what the document and the engine accept, the missing ones at their start values (or the old set's). */
function draftsOf(ctx: CommandContext, featureId: string | null, given: readonly GivenSet[], old: readonly FilletSet[]): FilletSetDraft[] {
  const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
  const body = given[0]?.edges[0]?.body;
  const seen = new Set<string>();
  return given.map((g, i) => {
    const at = `sets.${i}`;
    const before = old[i];
    for (const [j, e] of g.edges.entries()) {
      if (e.body !== body) failParams([{ path: `${at}.edges.${j}.body`, message: `A fillet takes edges of one body; "${e.body}" is not "${body}".`, code: "oneBody" }]);
      if (!offered.includes(e.body)) fail("not_found", `The document has no body "${e.body}" made by a step before this one.`, { id: e.body });
      const key = JSON.stringify([e.body, e.edge]);
      if (seen.has(key)) failParams([{ path: `${at}.edges.${j}.edge`, message: `The edge "${e.edge}" is named twice; an edge belongs to one set and is named once.`, code: "duplicate" }]);
      seen.add(key);
    }
    const radius = checkedRadius(`${at}.radius`, g.radius ?? before?.radius ?? defaultSetDraft().radius, "The radius");
    const course = courseOf(g, at, before);
    const variable = variableOf(g, at, course, radius, before);
    return { edges: g.edges.map((e) => ({ body: e.body, edge: e.edge })), radius, ...(variable ? { variable } : {}) };
  });
}

async function commit(editor: FilletEditor, draft: FilletDraft) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, body: draft.sets[0]?.edges[0]?.body ?? null };
}

export function defineFilletCommands(registry: CommandRegistry): void {
  registry.define({
    id: "fillet.create",
    title: "commands.fillet.create",
    params: object(shape),
    available: needsBody,
    run: async (ctx, raw) => {
      const p = raw as { sets: GivenSet[] };
      const draft: FilletDraft = { sets: draftsOf(ctx, null, p.sets, []) };
      return commit(startFillet(hostFor(ctx), draft), draft);
    },
  });

  registry.define({
    id: "fillet.edit",
    title: "commands.fillet.edit",
    params: object(editShape),
    available: needsFillet,
    run: async (ctx, raw) => {
      const p = raw as { feature: string; sets?: GivenSet[] };
      const id = p.feature;
      const feature = filletStep(ctx.store.getSnapshot(), id);
      if (!feature) fail("not_found", `The document has no fillet step "${id}".`, { id });
      const draft: FilletDraft = p.sets !== undefined ? { sets: draftsOf(ctx, id, p.sets, feature.sets) } : draftOf(feature);
      const editor = editFillet(hostFor(ctx), id);
      editor.set(draft);
      return commit(editor, draft);
    },
  });
}
