// The commands of the thicken step: `thicken.create` and `thicken.edit`, for the command interface, scripts and tests. They use the same editor as
// the dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command
// commits what the dialog would commit, or nothing (one undo step).
//
// The faces are named by the caller as the document stores them (the body and the persistent face name): a command never works one out from the
// geometry. Whether a face exists at this place of the timeline and whether the thickening can be built is the engine's answer when the step is
// previewed (reference_lost, reference_ambiguous, thicken_failed, ...).
import { expectOk } from "../../commands/common.ts";
import { array, object, oneOf, optional, quantity, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { BodyFaceRef, Quantity } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { newComponentFor, newComponentParam } from "../common/new-component-param.ts";
import { needsNoOpenSketchFor } from "../primitive-common/availability.ts";
import type { ThickenDraft, ThickenEditor } from "./editor.ts";
import { thickenStep } from "./feature.ts";
import { MIN_THICKEN_MM, THICKEN_SIDES, type ThickenSide } from "./spec.ts";
import { defaultDraft, draftOf, editThicken, hostOf, startThicken } from "./start.ts";

const OPERATIONS = ["newBody", "join", "cut", "intersect"] as const;

const shape = {
  faces: array(
    object({ body: string({ minLength: 1, description: "Id of the body." }), face: string({ minLength: 1, description: "Persistent face name, e.g. f2:end." }) }),
    { minItems: 1, description: "The faces to thicken; all of one body." },
  ),
  thickness: optional(quantity("length", { sign: "positive", description: `The thickness (default 10 mm), at least ${MIN_THICKEN_MM} mm; with side "both" the total thickness.` })),
  side: optional(oneOf(THICKEN_SIDES, { description: "outside (default): along the face normals; inside: against them; both: half to each side." })),
  operation: optional(oneOf(OPERATIONS, { description: "newBody (default) makes a new body; join, cut and intersect work on the bodies in targets." })),
  targets: optional(array(string({ minLength: 1 }), { description: "The bodies of earlier steps a join (one), cut or intersect (one or more) works on." })),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the thicken step." }), ...shape, faces: optional(shape.faces) };

function hostFor(ctx: CommandContext) {
  const t = () => i18n.getState().t;
  return hostOf(ctx.model, { step: (n) => t()("steps.thicken.stepName", { n }), body: (n) => featureNames(t()).body(n) });
}

function needsBody(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: "The document has no body to thicken a face of." };
}

function needsThicken(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "thicken") ? true : { reason: "no_thicken", message: "The document has no thicken step." };
}

interface Given {
  faces?: BodyFaceRef[];
  thickness?: Quantity;
  side?: ThickenSide;
  operation?: (typeof OPERATIONS)[number];
  targets?: string[];
}

/** The faces of one body that an earlier step makes. */
function facesOf(ctx: CommandContext, featureId: string | null, faces: readonly BodyFaceRef[]): BodyFaceRef[] {
  const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
  const first = faces[0];
  if (!first) failParams([{ path: "faces", message: "Name at least one face.", code: "required" }]);
  faces.forEach((f, i) => {
    if (f.body !== first.body) failParams([{ path: `faces.${i}.body`, message: `A thickening takes faces of one body; "${f.body}" is not "${first.body}".`, code: "oneBody" }]);
    if (!offered.includes(f.body)) fail("not_found", `The document has no body "${f.body}" made by a step before this one.`, { id: f.body });
  });
  const seen = new Set<string>();
  for (const [i, f] of faces.entries()) {
    if (seen.has(f.face)) failParams([{ path: `faces.${i}.face`, message: `The face "${f.face}" is named twice.`, code: "duplicate" }]);
    seen.add(f.face);
  }
  return faces.map((f) => ({ body: f.body, face: f.face }));
}

/** The operation and its targets: a join takes exactly one body, cut and intersect one or more, newBody none. */
function choiceOf(ctx: CommandContext, featureId: string | null, p: Given, before: ThickenDraft["choice"]): ThickenDraft["choice"] {
  const operation = p.operation ?? before.operation;
  const targets = operation === "newBody" ? [] : (p.targets ?? before.targets);
  if (operation === "newBody" && p.targets !== undefined) failParams([{ path: "targets", message: "A new body has no target bodies.", code: "notAllowed" }]);
  if (operation !== "newBody") {
    if (targets.length === 0) failParams([{ path: "targets", message: `${operation} needs the body it works on in targets.`, code: "required" }]);
    if (operation === "join" && targets.length > 1) failParams([{ path: "targets", message: "A join changes exactly one body; name one.", code: "tooMany" }]);
    const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
    for (const id of targets) if (!offered.includes(id)) fail("refused", `The body "${id}" is not made by a step before this one.`, { reason: "target_not_before", id });
  }
  return { operation, targets };
}

function thicknessOf(p: Given, before: Quantity): Quantity {
  const thickness = p.thickness ?? before;
  if (thickness.value < MIN_THICKEN_MM) failParams([{ path: "thickness", message: `The thickness must be at least ${MIN_THICKEN_MM} mm.`, code: "tooThin" }]);
  return thickness;
}

async function commit(editor: ThickenEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, body: editor.bodyId };
}

export function defineThickenCommands(registry: CommandRegistry): void {
  registry.define({
    id: "thicken.create",
    title: "commands.thicken.create",
    params: object({ ...shape, newComponent: newComponentParam }),
    available: needsBody,
    run: async (ctx, raw) => {
      const p = raw as Given & { newComponent?: string };
      const base = defaultDraft(facesOf(ctx, null, p.faces ?? []));
      const draft: ThickenDraft = { faces: base.faces, thickness: thicknessOf(p, base.thickness), side: p.side ?? base.side, choice: choiceOf(ctx, null, p, base.choice) };
      const into = newComponentFor(ctx, p.newComponent, draft.choice.operation === "newBody");
      return into(startThicken(hostFor(ctx), draft), commit);
    },
  });

  registry.define({
    id: "thicken.edit",
    title: "commands.thicken.edit",
    params: object(editShape),
    available: needsThicken,
    run: async (ctx, raw) => {
      const p = raw as Given & { feature: string };
      const id = p.feature;
      const feature = thickenStep(ctx.store.getSnapshot(), id);
      if (!feature) fail("not_found", `The document has no thicken step "${id}".`, { id });
      const before = draftOf(feature);
      const draft: ThickenDraft = {
        faces: p.faces !== undefined ? facesOf(ctx, id, p.faces) : before.faces,
        thickness: thicknessOf(p, before.thickness),
        side: p.side ?? before.side,
        choice: choiceOf(ctx, id, p, before.choice),
      };
      const editor = editThicken(hostFor(ctx), id);
      editor.set(draft);
      return commit(editor);
    },
  });
}
