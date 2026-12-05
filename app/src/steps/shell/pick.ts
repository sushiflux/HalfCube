// What a click in the view means while the shell dialog is open. The dialog previews the shell: the body in the view is the result of the values so
// far, so the open faces are gone from it (or left as the ring the walls cut them into), and the cavity has faces of its own. The step can only name
// faces of the body BEFORE it, so a face of the shown body is translated to such a face:
//
//   - a face that keeps a name of the body (the outside of the walls in every mode, the ring an open face becomes) is that face;
//   - a face of the cavity (<step>:inner:<face>) stands for the face it follows, so a click on an inner wall opens that wall;
//   - any other face the step made (the rim of an opening, <step>:rim:<edge>) stands for no face of the body;
//   - a face a later step made (editing a shell with steps after it) is not there before the shell.
//
// Pure functions, run in Node; the command owns the choice and the view.
import type { BodyFaceRef, Feature } from "../../document/types.ts";
import type { BodyView } from "../../model/editors.ts";
import { isNamedBy, referenceName } from "../../model/reference-names.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { storedFaceName } from "../common/part-name.ts";

/** The part of a shown body the translation reads. */
export type ShownBody = Pick<BodyView, "id" | "faces">;

/** Why a thing of the view is no face of the body before the step. */
export type FaceRefusal = "notFace" | "madeByStep" | "madeLater";

export type FacePick = { face: BodyFaceRef } | { refusal: FaceRefusal };

/** What the translation needs of the document: the id of the shell step and the timeline it stands in. */
export interface PickContext {
  featureId: string;
  timeline: readonly Feature[];
}

const innerPrefix = (featureId: string): string => `${featureId}:inner:`;

/** A name the step gave (its own id leads the name or one of the names it joins). */
const madeByStep = (name: string, featureId: string): boolean => name.startsWith(`${featureId}:`) || name.includes(`|${featureId}:`);

/** The step a persistent name starts with ("f2" of "f2:side:l1", of "f2:end#1"). */
const leadingStep = (name: string): string => name.split(/[:#|]/, 1)[0] ?? name;

/** Whether the name was made by a step after the shell in the timeline (only an edit has such steps). */
function madeLater(name: string, ctx: PickContext): boolean {
  const ids = ctx.timeline.map((f) => f.id);
  const own = ids.indexOf(ctx.featureId);
  if (own < 0) return false;
  const made = ids.indexOf(leadingStep(name));
  return made > own;
}

/** The face of the body before the step that a thing of the shown body stands for, or why there is none. */
export function openFaceOf(ref: EntityRef, shown: readonly ShownBody[], ctx: PickContext): FacePick {
  if (ref.kind !== "face") return { refusal: "notFace" };
  const face = shown.find((b) => b.id === ref.bodyId)?.faces[ref.faceId];
  if (!face) return { refusal: "notFace" };
  const inner = innerPrefix(ctx.featureId);
  let name: string;
  if (face.name.startsWith(inner)) name = face.name.slice(inner.length);
  else if (madeByStep(face.name, ctx.featureId)) return { refusal: "madeByStep" };
  else name = referenceName(face);
  if (madeLater(name, ctx)) return { refusal: "madeLater" };
  return { face: { body: ref.bodyId, face: storedFaceName(name, ctx.timeline) } };
}

/** What the shown body has of a chosen open face, to mark it: the face while it is there (the ring an opening leaves keeps its name). */
export function shownOfOpenFaces(faces: readonly BodyFaceRef[], shown: readonly ShownBody[]): EntityRef[] {
  return faces.flatMap((f) => {
    const body = shown.find((b) => b.id === f.body);
    const faceId = body ? body.faces.findIndex((x) => isNamedBy(x, f.face)) : -1;
    return faceId >= 0 ? [{ kind: "face" as const, bodyId: f.body, faceId }] : [];
  });
}
