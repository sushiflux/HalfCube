// The commands of the shell step: `shell.create` and `shell.edit`, for the command interface, scripts and tests. They use the same editor as the
// dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command commits
// what the dialog would commit, or nothing (one undo step).
//
// The open faces are named by the caller as the document stores them (the body and the persistent face name): a command never works one out from the
// geometry. Whether a face exists at this place of the timeline and whether the shell can be built is the engine's answer when the step is previewed
// (reference_lost, reference_ambiguous, shell_failed, shell_too_thick, shell_splits).
import { expectOk } from "../../commands/common.ts";
import { array, object, oneOf, optional, quantity, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { BodyFaceRef, Quantity } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { needsNoOpenSketchFor } from "../primitive-common/availability.ts";
import type { ShellDraft, ShellEditor } from "./editor.ts";
import { shellStep } from "./feature.ts";
import { MIN_SHELL_MM, SHELL_SIDES, type ShellSide } from "./spec.ts";
import { defaultDraft, draftOf, editShell, hostOf, startShell } from "./start.ts";

const shape = {
  body: string({ minLength: 1, description: "Id of the body to hollow out, made by an earlier step." }),
  openFaces: optional(
    array(object({ body: string({ minLength: 1, description: "Id of the body." }), face: string({ minLength: 1, description: "Persistent face name, e.g. f2:end." }) }), {
      description: "The faces of the body that are removed, so the shell is open there (default: none, a closed hollow body).",
    }),
  ),
  thickness: optional(quantity("length", { sign: "positive", description: `The wall thickness (default 10 mm), at least ${MIN_SHELL_MM} mm; with side "both" the total thickness.` })),
  side: optional(oneOf(SHELL_SIDES, { description: "inside (default): the wall grows into the body, its outside stays; outside: out of it; both: half to each side." })),
};

const editShape = { feature: string({ minLength: 1, description: "Id of the shell step." }), ...shape, body: optional(shape.body) };

function hostFor(ctx: CommandContext) {
  return hostOf(ctx.model, { step: (n) => i18n.getState().t("steps.shell.stepName", { n }) });
}

function needsBody(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().components.some((c) => c.bodies.length > 0) ? true : { reason: "no_body", message: "The document has no body to hollow out." };
}

function needsShell(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return needsNoOpenSketchFor(ctx);
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "shell") ? true : { reason: "no_shell", message: "The document has no shell step." };
}

interface Given {
  body?: string;
  openFaces?: BodyFaceRef[];
  thickness?: Quantity;
  side?: ShellSide;
}

/** The body, made by a step before this one. */
function bodyOf(ctx: CommandContext, featureId: string | null, body: string): string {
  if (!bodiesBefore(ctx.store.getSnapshot(), featureId, ctx.store.activeComponent).includes(body)) fail("not_found", `The document has no body "${body}" made by a step before this one.`, { id: body });
  return body;
}

/** The open faces: all of the body, none named twice. */
function openFacesOf(body: string, faces: readonly BodyFaceRef[]): BodyFaceRef[] {
  const seen = new Set<string>();
  faces.forEach((f, i) => {
    if (f.body !== body) failParams([{ path: `openFaces.${i}.body`, message: `A shell opens faces of the body it hollows out; "${f.body}" is not "${body}".`, code: "oneBody" }]);
    if (seen.has(f.face)) failParams([{ path: `openFaces.${i}.face`, message: `The face "${f.face}" is named twice.`, code: "duplicate" }]);
    seen.add(f.face);
  });
  return faces.map((f) => ({ body: f.body, face: f.face }));
}

function thicknessOf(p: Given, before: Quantity): Quantity {
  const thickness = p.thickness ?? before;
  if (thickness.value < MIN_SHELL_MM) failParams([{ path: "thickness", message: `The wall thickness must be at least ${MIN_SHELL_MM} mm.`, code: "tooThin" }]);
  return thickness;
}

async function commit(editor: ShellEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, body: editor.bodyId };
}

export function defineShellCommands(registry: CommandRegistry): void {
  registry.define({
    id: "shell.create",
    title: "commands.shell.create",
    params: object(shape),
    available: needsBody,
    run: async (ctx, raw) => {
      const p = raw as Given & { body: string };
      const body = bodyOf(ctx, null, p.body);
      const base = defaultDraft({ body });
      const draft: ShellDraft = { body, openFaces: openFacesOf(body, p.openFaces ?? []), thickness: thicknessOf(p, base.thickness), side: p.side ?? base.side };
      return commit(startShell(hostFor(ctx), draft));
    },
  });

  registry.define({
    id: "shell.edit",
    title: "commands.shell.edit",
    params: object(editShape),
    available: needsShell,
    run: async (ctx, raw) => {
      const p = raw as Given & { feature: string };
      const id = p.feature;
      const feature = shellStep(ctx.store.getSnapshot(), id);
      if (!feature) fail("not_found", `The document has no shell step "${id}".`, { id });
      const before = draftOf(feature);
      const body = p.body !== undefined ? bodyOf(ctx, id, p.body) : feature.body;
      // Another body without new open faces: the open faces of the old one cannot stay.
      const faces = p.openFaces ?? (body === feature.body ? before.openFaces : []);
      const draft: ShellDraft = { body, openFaces: openFacesOf(body, faces), thickness: thicknessOf(p, before.thickness), side: p.side ?? before.side };
      const editor = editShell(hostFor(ctx), id);
      editor.set(draft);
      return commit(editor);
    },
  });
}
