// The commands of the revolve step: `revolve.create` and `revolve.edit`, for the command interface, scripts and tests. They use the same editor as
// the dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command
// commits what the dialog would commit, or nothing (one undo step).
//
// The areas and the axis are named by the caller as the document stores them (sketch and region key; a reference of the kinds an axis can be):
// a command never works one out from the geometry. Whether the areas exist, lie in one plane with the axis and are not crossed by it is the
// engine's answer when the step is previewed (profile_not_found, reference_unsuitable, revolve_axis_crosses, ...).
import { expectOk, sketchIsOpen } from "../../commands/common.ts";
import { array, object, oneOf, optional, quantity, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { ProfileRef, Quantity } from "../../document/types.ts";
import { repeatedProfile } from "../../document/kinds/refs.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { newComponentFor, newComponentParam } from "../common/new-component-param.ts";
import { geomRef } from "../construction-common/params.ts";
import type { RevolveDraft, RevolveEditor } from "./revolve-editor.ts";
import { revolveStep, type RevolveExtent } from "./revolve-feature.ts";
import { REVOLVE_DEFAULT_ANGLE, REVOLVE_MAX_ANGLE } from "./revolve-form.ts";
import { defaultDraft, draftOf, editRevolve, hostOf, startRevolve } from "./revolve-start.ts";

const EXTENTS = ["angle", "full", "symmetric", "twoSides"] as const satisfies readonly RevolveExtent[];
const OPERATIONS = ["newBody", "join", "cut", "intersect"] as const;

const shape = {
  profiles: array(
    object({ sketch: string({ minLength: 1, description: "Id of the sketch step." }), region: string({ minLength: 1, description: "Key of the closed area, as the engine names it." }) }),
    { minItems: 1, description: "The closed areas to revolve; all of one sketch." },
  ),
  axis: geomRef("axis", { description: "The axis to revolve about: a sketch line, an origin axis, a construction axis or a straight body edge. It lies in the plane of the areas or runs parallel to it." }),
  extent: optional(oneOf(EXTENTS, { description: "angle (default): from the sketch plane by angle; full: 360 degrees; symmetric: angle in total, half on each side; twoSides: angle one way and angle2 the other." })),
  angle: optional(quantity("angle", { sign: "nonZero", description: "Degrees, not 0, at most 360 in absolute value; the sign is the direction (right-hand rule about the axis). Default 360°. symmetric: the total, positive." })),
  angle2: optional(quantity("angle", { sign: "positive", description: "twoSides only: degrees against the direction of angle." })),
  operation: optional(oneOf(OPERATIONS, { description: "newBody (default) makes a new body; join, cut and intersect work on the bodies in targets." })),
  targets: optional(array(string({ minLength: 1 }), { description: "The bodies of earlier steps a join (one), cut or intersect (one or more) works on." })),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the revolve step." }), ...shape, profiles: optional(shape.profiles), axis: optional(shape.axis) };

function hostFor(ctx: CommandContext) {
  const t = () => i18n.getState().t;
  return hostOf(ctx.model, { step: (n) => t()("steps.revolve.stepName", { n }), body: (n) => featureNames(t()).body(n) });
}

function needsSketchStep(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "sketch") ? true : { reason: "no_sketch", message: "The document has no sketch to revolve." };
}

function needsRevolution(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "revolve") ? true : { reason: "no_revolution", message: "The document has no revolution." };
}

interface Given {
  profiles?: ProfileRef[];
  axis?: RevolveDraft["axis"];
  extent?: RevolveExtent;
  angle?: Quantity;
  angle2?: Quantity;
  operation?: (typeof OPERATIONS)[number];
  targets?: string[];
}

/** The draft from the parameters on top of the values before (the defaults of a new step, or the step being edited). */
function draftFrom(ctx: CommandContext, featureId: string | null, given: Given, before: RevolveDraft): RevolveDraft {
  const profiles = given.profiles ?? before.profiles;
  if (profiles.some((p) => p.sketch !== profiles[0]!.sketch)) {
    failParams([{ path: "profiles", message: "A revolution turns areas of one sketch; these are of several.", code: "oneSketch" }]);
  }
  const twice = repeatedProfile(profiles);
  if (twice >= 0) {
    const p = profiles[twice]!;
    failParams([{ path: `profiles.${twice}`, message: `The area "${p.region}" of sketch ${p.sketch} is named twice; a revolution takes each area once.`, code: "duplicate" }]);
  }
  const extent = given.extent ?? before.extent;
  const angle = given.angle ?? (extent === "full" ? { value: REVOLVE_MAX_ANGLE, unit: "deg" as const } : before.angle);
  const angle2 = extent === "twoSides" ? (given.angle2 ?? before.angle2 ?? { value: 90, unit: "deg" as const }) : null;
  if (given.angle2 !== undefined && extent !== "twoSides") failParams([{ path: "angle2", message: "angle2 belongs to the extent twoSides only.", code: "notAllowed" }]);
  if (Math.abs(angle.value) > REVOLVE_MAX_ANGLE) failParams([{ path: "angle", message: `An angle of a revolution is at most ${REVOLVE_MAX_ANGLE} degrees.`, code: "angleTooLarge" }]);
  if (extent === "symmetric" && angle.value <= 0) failParams([{ path: "angle", message: "A symmetric revolution needs a positive total angle.", code: "notPositive" }]);
  if (extent === "full" && given.angle !== undefined && Math.abs(given.angle.value) !== REVOLVE_MAX_ANGLE) {
    failParams([{ path: "angle", message: "A full revolution is 360 degrees; leave the angle out or use the extent angle.", code: "notAllowed" }]);
  }
  if (angle2 && Math.abs(angle.value) + angle2.value > REVOLVE_MAX_ANGLE) {
    failParams([{ path: "angle2", message: `The two angles together are more than ${REVOLVE_MAX_ANGLE} degrees.`, code: "sumTooLarge" }]);
  }
  const operation = given.operation ?? before.choice.operation;
  const targets = operation === "newBody" ? [] : (given.targets ?? before.choice.targets);
  if (operation === "newBody" && given.targets !== undefined) failParams([{ path: "targets", message: "A new body has no target bodies.", code: "notAllowed" }]);
  if (operation !== "newBody") {
    if (targets.length === 0) failParams([{ path: "targets", message: `${operation} needs the body it works on in targets.`, code: "required" }]);
    if (operation === "join" && targets.length > 1) failParams([{ path: "targets", message: "A join changes exactly one body; name one.", code: "tooMany" }]);
    const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
    for (const id of targets) if (!offered.includes(id)) fail("refused", `The body "${id}" is not made by a step before this one.`, { reason: "target_not_before", id });
  }
  return { profiles, axis: given.axis ?? before.axis, extent, angle, angle2, choice: { operation, targets } };
}

/** Commits the editor's values; on a refusal the preview is cancelled and nothing is committed. */
async function commit(editor: RevolveEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, body: editor.bodyId };
}

export function defineRevolveCommands(registry: CommandRegistry): void {
  registry.define({
    id: "revolve.create",
    title: "commands.revolve.create",
    params: object({ ...shape, newComponent: newComponentParam }),
    available: needsSketchStep,
    run: async (ctx, p) => {
      const given: Given = { profiles: p.profiles, axis: p.axis, ...(p.extent ? { extent: p.extent } : {}), ...(p.angle ? { angle: p.angle } : {}), ...(p.angle2 ? { angle2: p.angle2 } : {}), ...(p.operation ? { operation: p.operation } : {}), ...(p.targets ? { targets: p.targets } : {}) };
      const base = { ...defaultDraft(), angle: { value: REVOLVE_DEFAULT_ANGLE, unit: "deg" as const } };
      const draft = draftFrom(ctx, null, given, base);
      const into = newComponentFor(ctx, p.newComponent, draft.choice.operation === "newBody");
      return into(startRevolve(hostFor(ctx), draft), commit);
    },
  });

  registry.define({
    id: "revolve.edit",
    title: "commands.revolve.edit",
    params: object(editShape),
    available: needsRevolution,
    run: async (ctx, p) => {
      const feature = revolveStep(ctx.store.getSnapshot(), p.feature) ?? fail("not_found", `The document has no revolve step "${p.feature}".`, { id: p.feature });
      const given: Given = { ...(p.profiles ? { profiles: p.profiles } : {}), ...(p.axis ? { axis: p.axis } : {}), ...(p.extent ? { extent: p.extent } : {}), ...(p.angle ? { angle: p.angle } : {}), ...(p.angle2 ? { angle2: p.angle2 } : {}), ...(p.operation ? { operation: p.operation } : {}), ...(p.targets ? { targets: p.targets } : {}) };
      const draft = draftFrom(ctx, feature.id, given, draftOf(feature));
      const editor = editRevolve(hostFor(ctx), feature.id);
      editor.set(draft);
      return commit(editor);
    },
  });
}
