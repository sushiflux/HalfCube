// The commands of the mirror step: `mirror.create` and `mirror.edit`, for the command interface, scripts and tests. They use the same editor
// as the dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a
// command commits what the dialog would commit, or nothing (one undo step).
//
// The objects and the plane are named by the caller as the document stores them (body or step ids; the plane as a reference of a kind a plane
// can be): a command never works one out from the geometry. Whether they exist and serve is the engine's answer when the step is previewed
// (upstream_failed, reference_unsuitable, face_not_planar, mirror_overlap_none, ...).
import { expectOk, sketchIsOpen } from "../../commands/common.ts";
import { array, object, oneOf, optional, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { GeomRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { newComponentFor, newComponentParam } from "../common/new-component-param.ts";
import { geomRef } from "../construction-common/params.ts";
import type { MirrorDraft, MirrorEditor } from "./mirror-editor.ts";
import { mirrorStep, type MirrorSource } from "./mirror-feature.ts";
import { defaultDraft, draftOf, editMirror, hostOf, startMirror } from "./mirror-start.ts";

const SOURCES = ["bodies", "steps"] as const satisfies readonly MirrorSource[];
const OPERATIONS = ["newBody", "join", "cut", "intersect"] as const;

const shape = {
  source: optional(oneOf(SOURCES, { description: "bodies (default): mirrors bodies as they are; steps: mirrors what earlier body steps made (their tool bodies) and applies it again." })),
  objects: array(string({ minLength: 1 }), { minItems: 1, description: "Ids of the bodies or of the steps to mirror, as source says." }),
  plane: geomRef("plane", { description: "The mirror plane: an origin plane, a construction plane or a flat face of a body." }),
  operation: optional(oneOf(OPERATIONS, { description: "newBody (default): every mirror image becomes a body of its own; join, cut and intersect work on the bodies in targets." })),
  targets: optional(array(string({ minLength: 1 }), { description: "The bodies of earlier steps a join (one), cut or intersect (one or more) works on." })),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the mirror step." }), ...shape, objects: optional(shape.objects), plane: optional(shape.plane) };

function hostFor(ctx: CommandContext) {
  const t = () => i18n.getState().t;
  return hostOf(ctx.model, { step: (n) => t()("steps.mirror.stepName", { n }), body: (n) => featureNames(t()).body(n) });
}

function needsBody(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: "The document has no body to mirror." };
}

function needsMirror(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "mirror") ? true : { reason: "no_mirror", message: "The document has no mirror step." };
}

interface Given {
  source?: MirrorSource;
  objects?: string[];
  plane?: GeomRef;
  operation?: (typeof OPERATIONS)[number];
  targets?: string[];
}

function given(p: Partial<Record<keyof Given | "feature", unknown>>): Given {
  return Object.fromEntries(Object.entries(p).filter(([k, v]) => v !== undefined && k !== "feature")) as Given;
}

/** The draft from the parameters on top of the values before (the defaults of a new step, or the step being edited). */
function draftFrom(ctx: CommandContext, featureId: string | null, g: Given, before: MirrorDraft): MirrorDraft {
  const doc = ctx.store.getSnapshot();
  const operation = g.operation ?? before.choice.operation;
  const targets = operation === "newBody" ? [] : (g.targets ?? before.choice.targets);
  if (operation === "newBody" && g.targets !== undefined) failParams([{ path: "targets", message: "New bodies have no target bodies.", code: "notAllowed" }]);
  if (operation !== "newBody") {
    if (targets.length === 0) failParams([{ path: "targets", message: `${operation} needs the body it works on in targets.`, code: "required" }]);
    if (operation === "join" && targets.length > 1) failParams([{ path: "targets", message: "A join changes exactly one body; name one.", code: "tooMany" }]);
    const offered = bodiesBefore(doc, featureId, ctx.store.activeComponent);
    for (const id of targets) if (!offered.includes(id)) fail("refused", `The body "${id}" is not made by a step before this one.`, { reason: "target_not_before", id });
  }
  const source = g.source ?? before.source;
  return {
    source,
    objects: g.objects ?? (g.source !== undefined && g.source !== before.source ? [] : before.objects),
    plane: g.plane ?? before.plane,
    choice: { operation, targets },
  };
}

/** Commits the editor's values; on a refusal the preview is cancelled and nothing is committed. */
async function commit(editor: MirrorEditor) {
  const bodies = editor.bodyIds;
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, bodies };
}

export function defineMirrorCommands(registry: CommandRegistry): void {
  registry.define({
    id: "mirror.create",
    title: "commands.mirror.create",
    params: object({ ...shape, newComponent: newComponentParam }),
    available: needsBody,
    run: async (ctx, p) => {
      const g = given(p);
      const draft = draftFrom(ctx, null, g, defaultDraft());
      const into = newComponentFor(ctx, p.newComponent, draft.choice.operation === "newBody");
      return into(startMirror(hostFor(ctx), draft), commit);
    },
  });

  registry.define({
    id: "mirror.edit",
    title: "commands.mirror.edit",
    params: object(editShape),
    available: needsMirror,
    run: async (ctx, p) => {
      const feature = mirrorStep(ctx.store.getSnapshot(), p.feature) ?? fail("not_found", `The document has no mirror step "${p.feature}".`, { id: p.feature });
      const draft = draftFrom(ctx, feature.id, given(p), draftOf(feature));
      const editor = editMirror(hostFor(ctx), feature.id);
      editor.set(draft);
      return commit(editor);
    },
  });
}
