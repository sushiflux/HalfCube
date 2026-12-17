// The commands of the thread step: `thread.create` and `thread.edit`, for the command interface, scripts and tests. They use the same editor as the
// dialog, which previews the values through the engine and commits only after the preview of exactly these values succeeded, so a command commits
// what the dialog would commit (ONE undo step), or nothing.
//
// The face is named by the caller (body and persistent face name); a command never works it out from a click. What the shown model tells about the
// face (its side, its diameter) fills in what the call leaves out, like the dialog: the side, and the size that fits it. A face the shown model does
// not have needs `internal` (and gets the size M10 unless one is named).
import { expectOk, needsNoOpenSketch } from "../../commands/common.ts";
import { boolean, object, oneOf, optional, quantity, string, type Shape } from "../../commands/params.ts";
import { fail, failParams, type CommandContext, type CommandRegistry } from "../../commands/registry.ts";
import type { BodyFaceRef, Quantity } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import type { ThreadDraft, ThreadEditor } from "./editor.ts";
import { cylinderOfStored, type CylinderEstimate } from "./face-cylinder.ts";
import type { ThreadExtent } from "./feature.ts";
import { threadStep } from "./feature.ts";
import { maxPitch, samePitch } from "../common/metric-pitches.ts";
import { chosenOf, type ChosenSize } from "./form.ts";
import { DEFAULT_STANDARD, fitOf, readDesignation, standardOf, suggestSize, THREAD_STANDARDS, type ThreadStandardId } from "./standards.ts";
import { defaultDraft, draftOf, editThread, hostOf, START_SIZE, startThread } from "./start.ts";

interface Params {
  feature?: string;
  body?: string;
  face?: string;
  standard?: ThreadStandardId;
  size?: string;
  pitch?: Quantity;
  internal?: boolean;
  full?: boolean;
  length?: Quantity;
  offset?: Quantity;
  reversed?: boolean;
  modelled?: boolean;
}

const hostFor = (ctx: CommandContext) => hostOf(ctx.model, { step: (n) => i18n.getState().t("steps.thread.stepName", { n }) });

const STANDARD_IDS = Object.keys(THREAD_STANDARDS) as ThreadStandardId[];

/** What the shown model tells about the face, or null when it does not have it. */
const shownCylinder = (ctx: CommandContext, face: BodyFaceRef): CylinderEstimate | null => cylinderOfStored(face, ctx.model.getModelView().bodies);

/** The size the call names, looked up in its standard, with the pitch written behind it or the coarse one; a name the standard does not have is refused. */
function sizeOf(p: Params): ChosenSize | undefined {
  if (p.size === undefined) return undefined;
  const standard = standardOf(p.standard ?? DEFAULT_STANDARD)!;
  const named = readDesignation(standard, p.size);
  if (!named) {
    return failParams([
      { path: "size", message: `The size "${p.size}" is not in the table of the standard ${standard.id} (${standard.sizes.map((s) => s.name).join(", ")}).`, code: "unknownSize" },
    ]);
  }
  if (named.pitch !== undefined && p.pitch !== undefined && !samePitch(named.pitch, p.pitch.value)) {
    return failParams([{ path: "pitch", message: `The size "${p.size}" names its pitch already; leave pitch out or name the size without one.`, code: "notAllowed" }]);
  }
  const chosen = chosenOf(named.size.name, standard.id)!;
  return named.pitch !== undefined ? { ...chosen, pitch: { value: named.pitch, unit: "mm" } } : chosen;
}

/** The draft with the pitch the call names. A pitch the call names itself (or with the size) has to leave the thread a core. */
function withPitch(draft: ThreadDraft, p: Params): ThreadDraft {
  const next = p.pitch ? { ...draft, pitch: p.pitch } : draft;
  const max = next.diameter ? maxPitch(next.diameter.value) : Infinity;
  if ((p.pitch !== undefined || p.size !== undefined) && next.pitch.value > max) {
    failParams([{ path: "pitch", message: `The pitch of ${next.pitch.value} mm is too coarse for ${next.size}: at most ${Number(max.toFixed(3))} mm leave the thread a core.`, code: "tooLarge" }]);
  }
  return next;
}

/** Where the thread lies: whole face unless a length, an offset or reversed is named; full together with them is refused. */
function extentOf(p: Params, before: ThreadExtent | null): ThreadExtent {
  const partial = p.length !== undefined || p.offset !== undefined || p.reversed !== undefined;
  if (p.full === true && partial) failParams([{ path: "full", message: "A thread over the whole face (full: true) takes no length, offset or reversed.", code: "notAllowed" }]);
  if (p.offset !== undefined && p.offset.value < 0) failParams([{ path: "offset", message: `The offset is ${p.offset.value} mm; it must be 0 or more.`, code: "negative" }]);
  const wasPartial = before && !before.full ? before : null;
  if (p.full === true) return { full: true };
  // Nothing about the extent named: a new thread covers the face, an edited one stays as it is.
  if (p.full === undefined && !partial) return wasPartial ?? { full: true };
  const length = p.length ?? wasPartial?.length;
  if (!length) return failParams([{ path: "length", message: "A thread that does not cover the whole face needs its length.", code: "required" }]);
  const offset = p.offset ?? wasPartial?.offset;
  const reversed = p.reversed ?? wasPartial?.reversed ?? false;
  return { full: false, length, ...(offset ? { offset } : {}), ...(reversed ? { reversed: true } : {}) };
}

function withSize(draft: ThreadDraft, size: ChosenSize): ThreadDraft {
  const next: ThreadDraft = { ...draft, standard: size.standard, size: size.name, pitch: size.pitch };
  delete next.diameter;
  return size.diameter ? { ...next, diameter: size.diameter } : next;
}

async function commit(editor: ThreadEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId };
}

function shapeOf(forEdit: boolean): Shape {
  const common: Shape = {
    body: optional(string({ minLength: 1, description: "Id of the body whose cylindrical face carries the thread (with face)." })),
    face: optional(string({ minLength: 1, description: "Persistent name of the cylindrical face (the outside of a shaft or the wall of a hole)." })),
    standard: optional(oneOf(STANDARD_IDS, { description: "The standard the size comes from (default isoMetric: ISO metric threads M1.6 to M36)." })),
    size: optional(string({ minLength: 1, description: "The size by its name (M10; 10 and M1,6 are read too), with a pitch behind it if it is not the coarse one (M12x1.25). Default: the size that fits the face, else M10." })),
    pitch: optional(quantity("length", {
      sign: "positive",
      description: "The pitch, a fine one or any other that leaves the thread a core. Default: the coarse pitch of the size; unchanged when editing without a size.",
    })),
    internal: optional(boolean({ description: "An inner thread (the face is the wall of a hole). Default: what the shown model tells about the face; needed when it does not have the face." })),
    full: optional(boolean({ description: "Over the whole face (default when no length, offset or reversed is named)." })),
    length: optional(quantity("length", { sign: "positive", description: "Length of the thread along the face; makes it a partial thread. Shortened to the face by the engine." })),
    offset: optional(quantity("length", { description: "Distance of the thread from the end of the face where it starts (default 0); 0 or more." })),
    reversed: optional(boolean({ description: "The thread starts at the other end of the face." })),
    modelled: optional(boolean({
      description:
        "Cut the groove of the thread into the body (a modelled thread; at most 96 turns, and the face has to fit the size). Default: cosmetic for a new thread, unchanged when editing.",
    })),
  };
  return forEdit ? { feature: string({ minLength: 1, description: "Id of the thread step." }), ...common } : common;
}

function faceOf(p: Params, before: BodyFaceRef | null): BodyFaceRef {
  if (p.body === undefined && p.face === undefined && before) return before;
  if (p.body === undefined || p.face === undefined) {
    return failParams([{ path: p.body === undefined ? "body" : "face", message: "Give both: body (the id of the body) and face (the persistent name of its cylindrical face).", code: "required" }]);
  }
  return { body: p.body, face: p.face };
}

export function defineThreadCommands(registry: CommandRegistry): void {
  registry.define({
    id: "thread.create",
    title: "commands.thread.create",
    params: object(shapeOf(false)),
    available: needsNoOpenSketch,
    run: async (ctx, raw) => {
      const p = raw as Params;
      const face = faceOf(p, null);
      if (!ctx.store.getSnapshot().components.some((c) => c.bodies.some((b) => b.id === face.body))) fail("not_found", `The document has no body "${face.body}".`, { id: face.body });
      const cylinder = shownCylinder(ctx, face);
      const internal = p.internal ?? cylinder?.internal;
      if (internal === undefined) {
        return failParams([{ path: "internal", message: `The shown model has no face "${face.face}" of body "${face.body}" to tell its side; give internal.`, code: "required" }]);
      }
      const standard = standardOf(p.standard ?? DEFAULT_STANDARD)!;
      const size = sizeOf(p) ?? chosenOf(cylinder ? suggestSize(standard, cylinder.diameter, internal).name : START_SIZE, standard.id)!;
      const draft: ThreadDraft = { ...withPitch(withSize(defaultDraft(face, internal), size), p), fit: fitOf(standard, internal), extent: extentOf(p, null), modelled: p.modelled ?? false };
      return commit(startThread(hostFor(ctx), draft));
    },
  });

  registry.define({
    id: "thread.edit",
    title: "commands.thread.edit",
    params: object(shapeOf(true)),
    available: (ctx) =>
      ctx.workspace.sketch ? needsNoOpenSketch(ctx) : ctx.store.getSnapshot().timeline.some((f) => f.type === "thread") ? true : { reason: "no_thread", message: "The document has no thread step." },
    run: async (ctx, raw) => {
      const p = raw as Params;
      const id = p.feature!;
      const feature = threadStep(ctx.store.getSnapshot(), id);
      if (!feature) fail("not_found", `The document has no thread step "${id}".`, { id });
      const before = draftOf(feature);
      const face = faceOf(p, before.face);
      const faceChanged = face.body !== feature.face.body || face.face !== feature.face.face;
      // Another face tells its own side; the same face keeps the stored one unless the call names it.
      const internal = p.internal ?? (faceChanged ? (shownCylinder(ctx, face)?.internal ?? before.internal) : before.internal);
      const size = sizeOf(p);
      let draft: ThreadDraft = { ...before, face, internal, extent: extentOf(p, before.extent), modelled: p.modelled ?? before.modelled };
      if (size) draft = withSize(draft, size);
      draft = withPitch(draft, p);
      const standard = standardOf(draft.standard);
      if (standard) draft = { ...draft, fit: fitOf(standard, internal) };
      const editor = editThread(hostFor(ctx), id);
      editor.set(draft);
      return commit(editor);
    },
  });
}
