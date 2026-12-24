// Choosing the plane of a sketch in the 3D view or the tree: what is being chosen for, what a click on something does, and which words say
// why a face cannot carry a sketch. Pure functions on the model's own types, no React and no DOM (the window part is
// use-sketch-plane-pick.ts).
//
// The plane is only ever chosen on purpose: by "Neue Skizze" (or "Skizzenebene neu wählen") and then a click. A click on a face without one
// of them starts nothing, and nothing here works a plane out from the face under the pointer for some other tool.
import { facePlaneRefusal, planeKey } from "../../document/index.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { SketchPlaneChoice } from "../../model/editors.ts";
import { SketchPlaneError } from "../../model/sketch-frames.ts";
import { coordinateSystemPartOfRef } from "../../viewport/construction-pick.ts";
import type { EntityRef } from "../../viewport/types.ts";
import type { FaceLookup } from "../../steps/ui-types.ts";

/** What the choice is for: a sketch that does not exist yet, or the plane of an existing sketch (named for the hint). */
export type PlanePick = { kind: "new" } | { kind: "repick"; sketchId: string; name: string };

/**
 * Why a face cannot carry the sketch: it is curved, the shown model has no such face (or an earlier step removed it), an earlier step cut it
 * into several pieces so that it is not clear which one is meant, or it is made at or after the sketch's own step.
 */
export type PlaneRefusal = "notPlanar" | "notFound" | "ambiguous" | "notBefore";

export type PlanePickOutcome =
  /** A plane or a flat face the sketch can lie on. */
  | { kind: "choose"; choice: SketchPlaneChoice }
  /** A face that cannot carry it: the status line says why, the choice goes on. */
  | { kind: "refuse"; refusal: PlaneRefusal }
  /** Something that is no plane (a body edge, a sketch line): nothing happens. */
  | { kind: "ignore" };

/** What a pick needs to know: the faces of the shown model, the document, and the sketch whose plane is chosen (null: a new sketch at the end). */
export interface PlanePickContext {
  lookup: FaceLookup;
  doc: Pick<HalfCubeDocument, "timeline" | "components">;
  sketchId: string | null;
  /** The component a new sketch goes to; absent: the top one. */
  newIn?: string;
}

/**
 * A construction step under the pointer: a constructionPlane step before the sketch carries it; one at or after the sketch is refused like a
 * face made too late; a plane of a coordinate system likewise; a construction axis or point is no plane and is ignored. Whether the plane worked in the shown model is the model's
 * check when the sketch is made (a SketchPlaneError, see refusalOfError).
 */
function constructionPick(stepId: string, ctx: PlanePickContext): PlanePickOutcome {
  const part = coordinateSystemPartOfRef({ kind: "construction", stepId });
  const index = ctx.doc.timeline.findIndex((f) => f.id === (part?.step ?? stepId));
  if (ctx.doc.timeline[index]?.type !== (part ? "coordinateSystem" : "constructionPlane")) return { kind: "ignore" };
  if (part && part.part !== "xy" && part.part !== "xz" && part.part !== "yz") return { kind: "ignore" };
  const end = ctx.sketchId === null ? ctx.doc.timeline.length : ctx.doc.timeline.findIndex((f) => f.id === ctx.sketchId);
  if (end >= 0 && index >= end) return { kind: "refuse", refusal: "notBefore" };
  if (part) return { kind: "choose", choice: { kind: "coordinateSystem", step: part.step, part: part.part as "xy" | "xz" | "yz" } };
  return { kind: "choose", choice: { kind: "construction", step: stepId } };
}

/** What a click on this thing does while a plane is chosen. */
export function decidePlanePick(ref: EntityRef, ctx: PlanePickContext): PlanePickOutcome {
  if (ref.kind === "plane") return { kind: "choose", choice: { kind: "originPlane", plane: ref.plane } };
  if (ref.kind === "construction") return constructionPick(ref.stepId, ctx);
  if (ref.kind !== "face") return { kind: "ignore" };
  // A face of a preview body, or one the shown model no longer has, cannot be named: the user chooses another one.
  const face = ctx.lookup(ref.bodyId, ref.faceId);
  if (!face) return { kind: "refuse", refusal: "notFound" };
  if (!face.plane) return { kind: "refuse", refusal: "notPlanar" };
  const faceRef = { body: ref.bodyId, face: face.name };
  // Only what the document rules out already; whether the engine finds the face is its own answer (reference_lost, reference_ambiguous).
  if (facePlaneRefusal(ctx.doc, ctx.sketchId, faceRef, ctx.newIn ?? null) !== null) return { kind: "refuse", refusal: "notBefore" };
  return { kind: "choose", choice: { kind: "bodyFace", face: faceRef } };
}

/**
 * The plane "Neue Skizze" starts on at once:
 *  - exactly one thing is selected in the view, and it is a flat face or a construction plane that can carry a new sketch: that face or plane;
 *  - only closed areas of sketches are selected, and their sketches all lie on the same plane (one sketch, or several with the same plane
 *    reference and axes): the plane of that sketch, so the new sketch has the same axes and the same coordinates.
 * Anything else (nothing, several faces, areas of sketches on different planes, an area with something else, a curved face, an edge) is
 * null and the user chooses.
 */
export function choiceFromSelection(selection: readonly EntityRef[], ctx: Omit<PlanePickContext, "sketchId">): SketchPlaneChoice | null {
  if (selection.length > 0 && selection.every((r) => r.kind === "profile")) return samePlaneOf(selection.map((r) => (r.kind === "profile" ? r.sketchId : "")), ctx.doc);
  const only = selection.length === 1 ? selection[0] : undefined;
  if (only?.kind !== "face" && only?.kind !== "construction") return null;
  const outcome = decidePlanePick(only, { ...ctx, sketchId: null });
  return outcome.kind === "choose" ? outcome.choice : null;
}

/** The plane of the first sketch when every one of them lies on exactly that plane (same plane reference, same up direction), else null. */
function samePlaneOf(sketchIds: readonly string[], doc: Pick<HalfCubeDocument, "timeline">): SketchPlaneChoice | null {
  const planes = sketchIds.map((id) => doc.timeline.find((f) => f.id === id && f.type === "sketch"));
  if (planes.some((f) => f === undefined || f.type !== "sketch")) return null;
  const keys = new Set(planes.map((f) => (f?.type === "sketch" ? planeKey(f.plane) : "")));
  return keys.size === 1 ? { kind: "sketchPlane", sketch: sketchIds[0]! } : null;
}

/** The text key of a refusal (main.sketchPlane.*). */
export const refusalKey = {
  notPlanar: "main.sketchPlane.faceNotPlanar",
  notFound: "main.sketchPlane.faceNotFound",
  ambiguous: "main.sketchPlane.faceAmbiguous",
  notBefore: "main.sketchPlane.faceNotBefore",
} as const satisfies Record<PlaneRefusal, string>;

/**
 * The refusal behind a problem code of the engine or the model, or null for any other code. The engine says reference_lost (nothing is left
 * of the stored face) or reference_ambiguous (an earlier step cut it into pieces); face_not_found is the application's own check of a picked
 * face against the shown model (older engines also sent it for a stored face). All of them ask for another plane.
 */
export function refusalOfCode(code: string | undefined): PlaneRefusal | null {
  if (code === "face_not_planar") return "notPlanar";
  if (code === "face_not_found" || code === "reference_lost") return "notFound";
  if (code === "reference_ambiguous") return "ambiguous";
  return null;
}

/**
 * The refusal a SketchPlaneError stands for. Without a problem the face is not made before the sketch (notBefore), or the model is not rebuilt
 * yet; both are told to the user as "choose a face the sketch can lie on". Null for any other error.
 */
export function refusalOfError(error: unknown): PlaneRefusal | null {
  if (!(error instanceof SketchPlaneError)) return null;
  return error.problem ? refusalOfCode(error.problem.code) : "notBefore";
}

/**
 * The refusal in the answer of a command (sketch.create, sketch.setPlane, sketch.edit): a refused command names the problem code or, for a
 * face the timeline rules out, the reason "face_not_usable". Null for any other answer, which is shown as an error.
 */
export function refusalOfAnswer(error: { code: string; details?: Record<string, unknown> | undefined }): PlaneRefusal | null {
  if (error.code !== "refused") return null;
  const reason = error.details?.reason;
  if (reason === "face_not_usable") return "notBefore";
  const problem = error.details?.problem as { code?: string } | undefined;
  return refusalOfCode(problem?.code) ?? refusalOfCode(typeof reason === "string" ? reason : undefined);
}

/** Whether a sketch lies on a face the shown model cannot give it any more: opening it asks for another plane instead of failing. */
export function needsNewFace(state: { state: string; problem?: { code: string } } | null): boolean {
  return state?.state === "failed" && refusalOfCode(state.problem?.code) !== null;
}

/** Why the entry "Skizzenebene neu wählen" cannot be used now, as a text key (null: it can). */
export function menuBlock(opts: { sketchOpen: boolean; extruding: boolean }): "main.sketchPlane.menuSketchOpen" | "main.sketchPlane.menuStepRunning" | null {
  if (opts.sketchOpen) return "main.sketchPlane.menuSketchOpen";
  if (opts.extruding) return "main.sketchPlane.menuStepRunning";
  return null;
}
