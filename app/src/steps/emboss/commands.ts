// The commands of the emboss step: `emboss.create` and `emboss.edit`, for the command interface, scripts and tests. They use the same editor as the
// dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command commits
// what the dialog would commit, or nothing (one undo step).
//
// The regions and the faces are named by the caller as the document stores them (sketch and region key; body and persistent face name): a command
// never works one out from the geometry. Whether a region lands on the faces and whether the emboss can be built is the engine's answer when the
// step is previewed (profile_not_found, reference_lost, emboss_outside_face, reference_unsuitable, ...).
import { expectOk } from "../../commands/common.ts";
import { array, boolean, object, oneOf, optional, quantity, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { BodyFaceRef, GeomRef, ProfileRef, Quantity } from "../../document/types.ts";
import { repeatedProfile } from "../../document/kinds/refs.ts";
import { i18n } from "../../i18n/runtime.ts";
import { geomRef } from "../construction-common/params.ts";
import { needsNoOpenSketchFor } from "../primitive-common/availability.ts";
import type { EmbossDraft, EmbossEditor } from "./editor.ts";
import { embossStep } from "./feature.ts";
import { EMBOSS_MODES, type EmbossMode } from "./spec.ts";
import { defaultDraft, draftOf, editEmboss, hostOf, startEmboss } from "./start.ts";

const shape = {
  profiles: array(
    object({ sketch: string({ minLength: 1, description: "Id of the sketch step." }), region: string({ minLength: 1, description: "Key of the closed area, as the engine names it." }) }),
    { minItems: 1, description: "The closed areas to emboss (also the letters of a text); all of one sketch." },
  ),
  faces: array(
    object({ body: string({ minLength: 1, description: "Id of the body." }), face: string({ minLength: 1, description: "Persistent face name, e.g. f2:side:c1." }) }),
    { minItems: 1, description: "The faces to emboss on; all of one body. The areas are cut to them." },
  ),
  depth: optional(quantity("length", { sign: "positive", description: "How far the areas stand out of the faces or are sunk into them (default 10 mm)." })),
  mode: optional(oneOf(EMBOSS_MODES, { description: "emboss (default): the areas stand out of the faces and are joined to the body; engrave: they are sunk into the faces and cut from the body." })),
  direction: optional(
    geomRef("axis", {
      description: "The direction the areas are projected onto the faces (a sketch line, an origin axis, a construction axis or a straight body edge); its sense does not matter. Absent: the sketch normal.",
    }),
  ),
};

const editShape = {
  feature: string({ minLength: 1, description: "Id of the emboss step." }),
  ...shape,
  profiles: optional(shape.profiles),
  faces: optional(shape.faces),
  normal: optional(boolean({ description: "true: project along the sketch normal again (takes the direction away)." })),
};

function hostFor(ctx: CommandContext) {
  return hostOf(ctx.model, { step: (n) => i18n.getState().t("steps.emboss.stepName", { n }) });
}

function needsBody(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  const doc = ctx.store.getSnapshot();
  if (!doc.components.some((c) => c.bodies.length > 0)) return { reason: "no_body", message: "The document has no body to emboss on." };
  return doc.timeline.some((f) => f.type === "sketch") ? true : { reason: "no_sketch", message: "The document has no sketch whose areas could be embossed." };
}

function needsEmboss(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "emboss") ? true : { reason: "no_emboss", message: "The document has no emboss step." };
}

interface Given {
  profiles?: ProfileRef[];
  faces?: BodyFaceRef[];
  depth?: Quantity;
  mode?: EmbossMode;
  direction?: GeomRef;
  normal?: boolean;
}

/** The areas, of one sketch. */
function profilesOf(profiles: readonly ProfileRef[]): ProfileRef[] {
  const first = profiles[0];
  if (!first) failParams([{ path: "profiles", message: "Name at least one closed area.", code: "required" }]);
  profiles.forEach((p, i) => {
    if (p.sketch !== first.sketch) failParams([{ path: `profiles.${i}.sketch`, message: `An emboss takes areas of one sketch; "${p.sketch}" is not "${first.sketch}".`, code: "oneSketch" }]);
  });
  const twice = repeatedProfile(profiles);
  if (twice >= 0) {
    const p = profiles[twice]!;
    failParams([{ path: `profiles.${twice}`, message: `The area "${p.region}" of sketch ${p.sketch} is named twice; an emboss takes each area once.`, code: "duplicate" }]);
  }
  return profiles.map((p) => ({ sketch: p.sketch, region: p.region }));
}

/** The faces of one body that an earlier step makes, each named once. */
function facesOf(ctx: CommandContext, featureId: string | null, faces: readonly BodyFaceRef[]): BodyFaceRef[] {
  const offered = bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent);
  const first = faces[0];
  if (!first) failParams([{ path: "faces", message: "Name at least one face.", code: "required" }]);
  const seen = new Set<string>();
  faces.forEach((f, i) => {
    if (f.body !== first.body) failParams([{ path: `faces.${i}.body`, message: `An emboss works on faces of one body; "${f.body}" is not "${first.body}".`, code: "oneBody" }]);
    if (!offered.includes(f.body)) fail("not_found", `The document has no body "${f.body}" made by a step before this one.`, { id: f.body });
    if (seen.has(f.face)) failParams([{ path: `faces.${i}.face`, message: `The face "${f.face}" is named twice.`, code: "duplicate" }]);
    seen.add(f.face);
  });
  return faces.map((f) => ({ body: f.body, face: f.face }));
}

function directionOf(p: Given, before: GeomRef | null): GeomRef | null {
  if (p.normal === true && p.direction !== undefined) failParams([{ path: "direction", message: "Give a direction or normal, not both.", code: "notAllowed" }]);
  return p.normal === true ? null : (p.direction ?? before);
}

async function commit(editor: EmbossEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId };
}

export function defineEmbossCommands(registry: CommandRegistry): void {
  registry.define({
    id: "emboss.create",
    title: "commands.emboss.create",
    params: object(shape),
    available: needsBody,
    run: async (ctx, raw) => {
      const p = raw as Given;
      const base = defaultDraft(profilesOf(p.profiles ?? []), facesOf(ctx, null, p.faces ?? []));
      const draft: EmbossDraft = { ...base, depth: p.depth ?? base.depth, mode: p.mode ?? base.mode, direction: directionOf(p, null) };
      return commit(startEmboss(hostFor(ctx), draft));
    },
  });

  registry.define({
    id: "emboss.edit",
    title: "commands.emboss.edit",
    params: object(editShape),
    available: needsEmboss,
    run: async (ctx, raw) => {
      const p = raw as Given & { feature: string };
      const id = p.feature;
      const feature = embossStep(ctx.store.getSnapshot(), id);
      if (!feature) fail("not_found", `The document has no emboss step "${id}".`, { id });
      const before = draftOf(feature);
      const draft: EmbossDraft = {
        profiles: p.profiles !== undefined ? profilesOf(p.profiles) : before.profiles,
        faces: p.faces !== undefined ? facesOf(ctx, id, p.faces) : before.faces,
        depth: p.depth ?? before.depth,
        mode: p.mode ?? before.mode,
        direction: directionOf(p, before.direction),
      };
      const editor = editEmboss(hostFor(ctx), id);
      editor.set(draft);
      return commit(editor);
    },
  });
}
