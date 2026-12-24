// The commands of the scale step: `scale.create` and `scale.edit`, for the command interface, scripts and tests. They use the same editor as the
// dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command commits
// what the dialog would commit, or nothing (one undo step).
//
// The bodies and the reference point are named by the caller as the document stores them (body ids; the point as a reference of a kind a point can
// be): a command never works one out from the geometry. Whether they exist at this place of the timeline and whether the result stays inside the
// model limits is the engine's answer when the step is previewed (upstream_failed, reference_lost, extent_exceeded, ...).
import { needsNoOpenSketch, expectOk } from "../../commands/common.ts";
import { array, number, object, optional, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { GeomRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { geomRef } from "../construction-common/params.ts";
import type { ScaleDraft, ScaleEditor } from "./editor.ts";
import { scaleStep, type FactorChoice } from "./feature.ts";
import { DEFAULT_SCALE_FACTOR, MIN_SCALE_FACTOR } from "./spec.ts";
import { defaultDraft, draftOf, editScale, hostOf, startScale } from "./start.ts";

const factors = object(
  {
    x: number({ description: `Factor along the X axis, at least ${MIN_SCALE_FACTOR}.` }),
    y: number({ description: `Factor along the Y axis, at least ${MIN_SCALE_FACTOR}.` }),
    z: number({ description: `Factor along the Z axis, at least ${MIN_SCALE_FACTOR}.` }),
  },
  { description: "One factor per model axis (a non-uniform scaling): planes stay planes, curved faces and edges become free-form (B-spline) geometry. Not together with factor." },
);

const shape = {
  bodies: array(string({ minLength: 1 }), { minItems: 1, description: "Ids of the bodies to scale; each keeps its id and is changed in place. All bodies of one step are scaled about the same point." }),
  point: optional(geomRef("point", { description: "The point that stays where it is: the origin point, a construction point, a corner of a body or a sketch point. Default: the origin." })),
  factor: optional(number({ description: `One factor for all three axes (default ${DEFAULT_SCALE_FACTOR}), at least ${MIN_SCALE_FACTOR}; above 1 enlarges, below 1 shrinks. Not together with factors.` })),
  factors: optional(factors),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the scale step." }), ...shape, bodies: optional(shape.bodies) };

function hostFor(ctx: CommandContext) {
  return hostOf(ctx.model, { step: (n) => i18n.getState().t("steps.scale.stepName", { n }) });
}

function needsBody(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketch(ctx);
  return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: "The document has no body to scale." };
}

function needsScale(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketch(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "scale") ? true : { reason: "no_scale", message: "The document has no scale step." };
}

interface Given {
  bodies?: string[];
  point?: GeomRef;
  factor?: number;
  factors?: { x: number; y: number; z: number };
}

/** The bodies of the step: named once each, all made by a step before this one. */
function bodiesOf(ctx: CommandContext, featureId: string | null, ids: readonly string[]): string[] {
  const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
  const seen = new Set<string>();
  for (const [i, id] of ids.entries()) {
    if (seen.has(id)) failParams([{ path: `bodies.${i}`, message: `The body "${id}" is named twice.`, code: "duplicate" }]);
    seen.add(id);
    if (!offered.includes(id)) fail("not_found", `The document has no body "${id}" made by a step before this one.`, { id });
  }
  return [...ids];
}

/** A factor as a command states it: a finite number of at least the smallest the engine takes. */
function checkedFactor(path: string, value: number): number {
  if (!(value > 0)) failParams([{ path, message: `The factor must be greater than 0 (a negative one would mirror the body); got ${value}.`, code: "notPositive" }]);
  if (value < MIN_SCALE_FACTOR) failParams([{ path, message: `The factor must be at least ${MIN_SCALE_FACTOR}; got ${value}.`, code: "tooSmall" }]);
  return value;
}

/** The factors from the parameters, on top of the factors before (a new step: one factor of the default). */
function factorsOf(p: Given, before: FactorChoice): FactorChoice {
  if (p.factor !== undefined && p.factors !== undefined) failParams([{ path: "factors", message: "Give either factor (one for all axes) or factors (one per axis), not both.", code: "bothFactors" }]);
  if (p.factors) return { mode: "axes", x: { value: checkedFactor("factors.x", p.factors.x) }, y: { value: checkedFactor("factors.y", p.factors.y) }, z: { value: checkedFactor("factors.z", p.factors.z) } };
  if (p.factor !== undefined) return { mode: "uniform", factor: { value: checkedFactor("factor", p.factor) } };
  return before;
}

async function commit(editor: ScaleEditor, bodies: readonly string[]) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, bodies: [...bodies] };
}

export function defineScaleCommands(registry: CommandRegistry): void {
  registry.define({
    id: "scale.create",
    title: "commands.scale.create",
    params: object(shape),
    available: needsBody,
    run: async (ctx, raw) => {
      const p = raw as Given;
      const before = defaultDraft();
      const draft: ScaleDraft = { bodies: bodiesOf(ctx, null, p.bodies ?? []), point: p.point ?? before.point, factors: factorsOf(p, before.factors) };
      return commit(startScale(hostFor(ctx), draft), draft.bodies);
    },
  });

  registry.define({
    id: "scale.edit",
    title: "commands.scale.edit",
    params: object(editShape),
    available: needsScale,
    run: async (ctx, raw) => {
      const p = raw as Given & { feature: string };
      const id = p.feature;
      const feature = scaleStep(ctx.store.getSnapshot(), id);
      if (!feature) fail("not_found", `The document has no scale step "${id}".`, { id });
      const before = draftOf(feature);
      const draft: ScaleDraft = { bodies: p.bodies !== undefined ? bodiesOf(ctx, id, p.bodies) : before.bodies, point: p.point ?? before.point, factors: factorsOf(p, before.factors) };
      const editor = editScale(hostFor(ctx), id);
      editor.set(draft);
      return commit(editor, draft.bodies);
    },
  });
}
