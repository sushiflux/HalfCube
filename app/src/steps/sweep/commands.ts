// The commands of the sweep step: `sweep.create` and `sweep.edit`, for the command interface, scripts and tests. They use the same editor as
// the dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command
// commits what the dialog would commit, or nothing (one undo step).
//
// The areas and the path are named by the caller as the document stores them (sketch and region key; curves of sketches and edges of bodies in
// the order of the chain): a command never works one out from the geometry. Whether the areas exist, whether the curves join into one chain and
// whether the sweep is possible is the engine's answer when the step is previewed (profile_not_found, reference_unsuitable,
// sweep_self_intersects, ...).
import { expectOk, sketchIsOpen } from "../../commands/common.ts";
import { array, number, object, oneOf, optional, quantity, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { ProfileRef, Quantity } from "../../document/types.ts";
import { repeatedProfile } from "../../document/kinds/refs.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { newComponentFor, newComponentParam } from "../common/new-component-param.ts";
import { geomRef } from "../construction-common/params.ts";
import type { SweepDraft, SweepEditor } from "./sweep-editor.ts";
import { sweepStep, type SweepOrientation } from "./sweep-feature.ts";
import { SWEEP_MAX_TWIST } from "./sweep-form.ts";
import { defaultDraft, draftOf, editSweep, hostOf, startSweep } from "./sweep-start.ts";

const ORIENTATIONS = ["frenet", "fixed"] as const satisfies readonly SweepOrientation[];
const OPERATIONS = ["newBody", "join", "cut", "intersect"] as const;

const shape = {
  profiles: array(
    object({ sketch: string({ minLength: 1, description: "Id of the sketch step." }), region: string({ minLength: 1, description: "Key of the closed area, as the engine names it." }) }),
    { minItems: 1, description: "The closed areas to sweep; all of one sketch." },
  ),
  path: array(geomRef("curve", { description: "A link of the path: a sketch curve { kind: sketchCurve, sketch, curve } or a body edge { kind: bodyEdge, edge: { body, edge } }." }), {
    minItems: 1,
    description: "The path as a chain in order: every link joins the next at an end. The profile lies where the path starts.",
  }),
  orientation: optional(oneOf(ORIENTATIONS, { description: "frenet (default): the profile turns with the path; fixed: it keeps its direction in space." })),
  twist: optional(quantity("angle", { sign: "any", description: `Degrees the profile turns about the path from its start to its end (right-hand rule along the path), at most ${SWEEP_MAX_TWIST} in absolute value. Only with orientation frenet. Default 0.` })),
  scale: optional(number({ description: "Size of the profile at the end of the path relative to its start, greater than 0. Default 1." })),
  operation: optional(oneOf(OPERATIONS, { description: "newBody (default) makes a new body; join, cut and intersect work on the bodies in targets." })),
  targets: optional(array(string({ minLength: 1 }), { description: "The bodies of earlier steps a join (one), cut or intersect (one or more) works on." })),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the sweep step." }), ...shape, profiles: optional(shape.profiles), path: optional(shape.path) };

function hostFor(ctx: CommandContext) {
  const t = () => i18n.getState().t;
  return hostOf(ctx.model, { step: (n) => t()("steps.sweep.stepName", { n }), body: (n) => featureNames(t()).body(n) });
}

function needsSketchStep(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "sketch") ? true : { reason: "no_sketch", message: "The document has no sketch to sweep." };
}

function needsSweep(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "sweep") ? true : { reason: "no_sweep", message: "The document has no sweep." };
}

interface Given {
  profiles?: ProfileRef[];
  path?: SweepDraft["path"];
  orientation?: SweepOrientation;
  twist?: Quantity;
  scale?: number;
  operation?: (typeof OPERATIONS)[number];
  targets?: string[];
}

/** The draft from the parameters on top of the values before (the defaults of a new step, or the step being edited). */
function draftFrom(ctx: CommandContext, featureId: string | null, given: Given, before: SweepDraft): SweepDraft {
  const profiles = given.profiles ?? before.profiles;
  if (profiles.some((p) => p.sketch !== profiles[0]!.sketch)) {
    failParams([{ path: "profiles", message: "A sweep moves areas of one sketch; these are of several.", code: "oneSketch" }]);
  }
  const twice = repeatedProfile(profiles);
  if (twice >= 0) {
    const p = profiles[twice]!;
    failParams([{ path: `profiles.${twice}`, message: `The area "${p.region}" of sketch ${p.sketch} is named twice; a sweep takes each area once.`, code: "duplicate" }]);
  }
  const path = given.path ?? before.path;
  const orientation = given.orientation ?? before.orientation;
  const twist = given.twist ?? before.twist;
  if (twist && orientation === "fixed" && twist.value !== 0) {
    failParams([{ path: "twist", message: "A profile that keeps its direction (orientation fixed) cannot turn about the path; use orientation frenet or leave the twist out.", code: "notAllowed" }]);
  }
  if (twist && Math.abs(twist.value) > SWEEP_MAX_TWIST) {
    failParams([{ path: "twist", message: `The twist of a sweep is at most ${SWEEP_MAX_TWIST} degrees in absolute value.`, code: "angleTooLarge" }]);
  }
  const scaleValue = given.scale ?? before.scale?.value;
  if (scaleValue !== undefined && !(scaleValue > 0)) failParams([{ path: "scale", message: "The scale of a sweep must be greater than 0.", code: "notPositive" }]);
  const scale = given.scale !== undefined ? (given.scale === 1 ? null : { value: given.scale }) : before.scale;
  const operation = given.operation ?? before.choice.operation;
  const targets = operation === "newBody" ? [] : (given.targets ?? before.choice.targets);
  if (operation === "newBody" && given.targets !== undefined) failParams([{ path: "targets", message: "A new body has no target bodies.", code: "notAllowed" }]);
  if (operation !== "newBody") {
    if (targets.length === 0) failParams([{ path: "targets", message: `${operation} needs the body it works on in targets.`, code: "required" }]);
    if (operation === "join" && targets.length > 1) failParams([{ path: "targets", message: "A join changes exactly one body; name one.", code: "tooMany" }]);
    const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
    for (const id of targets) if (!offered.includes(id)) fail("refused", `The body "${id}" is not made by a step before this one.`, { reason: "target_not_before", id });
  }
  return { profiles, path, orientation, twist: twist && twist.value === 0 && twist.expression === undefined ? null : twist, scale, choice: { operation, targets } };
}

/** Commits the editor's values; on a refusal the preview is cancelled and nothing is committed. */
async function commit(editor: SweepEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, body: editor.bodyId };
}

export function defineSweepCommands(registry: CommandRegistry): void {
  registry.define({
    id: "sweep.create",
    title: "commands.sweep.create",
    params: object({ ...shape, newComponent: newComponentParam }),
    available: needsSketchStep,
    run: async (ctx, p) => {
      const given: Given = {
        profiles: p.profiles,
        path: p.path,
        ...(p.orientation ? { orientation: p.orientation } : {}),
        ...(p.twist ? { twist: p.twist } : {}),
        ...(p.scale !== undefined ? { scale: p.scale } : {}),
        ...(p.operation ? { operation: p.operation } : {}),
        ...(p.targets ? { targets: p.targets } : {}),
      };
      const draft = draftFrom(ctx, null, given, defaultDraft());
      const into = newComponentFor(ctx, p.newComponent, draft.choice.operation === "newBody");
      return into(startSweep(hostFor(ctx), draft), commit);
    },
  });

  registry.define({
    id: "sweep.edit",
    title: "commands.sweep.edit",
    params: object(editShape),
    available: needsSweep,
    run: async (ctx, p) => {
      const feature = sweepStep(ctx.store.getSnapshot(), p.feature) ?? fail("not_found", `The document has no sweep step "${p.feature}".`, { id: p.feature });
      const given: Given = {
        ...(p.profiles ? { profiles: p.profiles } : {}),
        ...(p.path ? { path: p.path } : {}),
        ...(p.orientation ? { orientation: p.orientation } : {}),
        ...(p.twist ? { twist: p.twist } : {}),
        ...(p.scale !== undefined ? { scale: p.scale } : {}),
        ...(p.operation ? { operation: p.operation } : {}),
        ...(p.targets ? { targets: p.targets } : {}),
      };
      const draft = draftFrom(ctx, feature.id, given, draftOf(feature));
      const editor = editSweep(hostFor(ctx), feature.id);
      editor.set(draft);
      return commit(editor);
    },
  });
}
