// What "Drücken/Ziehen" does with what the user points at. The command is no step kind of its own : it hands each target to the command that already does the job, and every way ends in a step of the timeline.
//
//   - a closed area of a sketch      -> the extrusion starts with that area (the existing command, its dialog);
//   - a face a fillet step made      -> that fillet step opens with the face's set chosen, so the radius changes;
//   - any other face of a body       -> an offset face step written with `tool: "pressPull"` (only its name and icon follow the tool).
//
// What decides is only the kind of the object and, for a face, whether a fillet step of the document named it; never the geometry around it. A
// face next to a fillet that would not move with it is left to the engine's check before the kernel (offset_face_tangent with the hint to choose
// the neighbour too or to change the fillet), so the user always sees a step or a named problem, never a face removed or a choice made silently.
//
// Pure functions: the document, the faces of the shown bodies and the view's references in, a decision out. No React, no engine.
import type { BodyFaceRef, HalfCubeDocument } from "../../document/types.ts";
import type { FaceBody } from "../../screens/main/profile-bridge.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { filletSetOfFace, type FilletFaceTarget } from "../fillet/describe.ts";
import type { FaceLookup } from "../ui-types.ts";

/** The plane of a flat face as the engine reports it (a point on it and its outward normal): where the drag arrow stands. */
export type FacePlane = NonNullable<FaceBody["faces"][number]["plane"]>;

/** A face chosen for the offset, with its plane when it is flat (null: a curved face, which gets no arrow). */
export interface ChosenFace {
  face: BodyFaceRef;
  plane: FacePlane | null;
}

/** What one click (or the one object selected before the start) means. */
export type PressPullTarget =
  /** A closed area of a finished sketch: the extrusion starts with it. */
  | { kind: "area"; area: Extract<EntityRef, { kind: "profile" }> }
  /** A face a fillet step made: that step opens. `corner`: the face fills a corner where several sets may meet. */
  | { kind: "fillet"; fillet: FilletFaceTarget; corner: boolean }
  /** Any other face of a body: it moves along its normal (an offset face step written by Drücken/Ziehen). */
  | { kind: "face"; chosen: ChosenFace }
  /** A face of a body that is only shown as a preview: it has no name a step could store yet. */
  | { kind: "notNamed" }
  /** Nothing the command works on (an edge, a plane, empty space). */
  | { kind: "none" };

/** What the command starts with when it is started from the toolbar (or the repeat key), from what is selected in the view. */
export type PressPullSeed =
  /** Areas or sketches are selected (and no face): the extrusion starts and takes them from the selection itself. */
  | { kind: "extrude" }
  /** One face is selected and a fillet step made it. */
  | { kind: "fillet"; fillet: FilletFaceTarget; corner: boolean }
  /** Faces of one body are selected: the dialog opens with them (the body of the first one; faces of other bodies are left out). */
  | { kind: "faces"; chosen: ChosenFace[] }
  /** Nothing usable is selected: the command waits for a click. */
  | { kind: "pick" };

/** The persistent name of a face the view shows (what the engine named it), undefined for a face that is not there or belongs to a preview. */
function persistentName(bodies: readonly FaceBody[], bodyId: string, faceId: number): string | undefined {
  const body = bodies.find((b) => b.id === bodyId && !b.preview);
  return body?.faces[faceId]?.name;
}

/** The fillet step that made a face, by both of its names (the persistent one and the one a reference stores); null when no fillet step did. */
function filletOf(doc: HalfCubeDocument, names: readonly (string | undefined)[]): FilletFaceTarget | null {
  for (const name of names) {
    if (name === undefined) continue;
    const found = filletSetOfFace(doc, name);
    if (found) return found;
  }
  return null;
}

const planeOf = (plane: unknown): FacePlane | null => (plane && typeof plane === "object" && "normal" in plane && "point" in plane ? (plane as FacePlane) : null);

/** What a face of the view means: a fillet face, a face to move, or one without a name yet. */
function faceTarget(doc: HalfCubeDocument, bodies: readonly FaceBody[], ref: Extract<EntityRef, { kind: "face" }>, lookup: FaceLookup): PressPullTarget {
  const stored = lookup(ref.bodyId, ref.faceId);
  if (!stored) return { kind: "notNamed" };
  const fillet = filletOf(doc, [persistentName(bodies, ref.bodyId, ref.faceId), stored.name]);
  if (fillet) return { kind: "fillet", fillet, corner: fillet.corner !== null };
  return { kind: "face", chosen: { face: { body: ref.bodyId, face: stored.name }, plane: planeOf(stored.plane) } };
}

/** What a click in the view means while the command waits for its target. */
export function targetOfPick(doc: HalfCubeDocument, bodies: readonly FaceBody[], ref: EntityRef, lookup: FaceLookup): PressPullTarget {
  if (ref.kind === "profile") return { kind: "area", area: ref };
  if (ref.kind === "face") return faceTarget(doc, bodies, ref, lookup);
  return { kind: "none" };
}

/**
 * Where the command starts from what is selected:
 *   - faces win (as for the extrusion): one fillet face opens its fillet step; otherwise the faces of the first face's body go into the dialog,
 *     fillet faces among them too (moving a smooth group together is what the engine's tangent check asks for);
 *   - areas or sketches without a face: the extrusion, which reads the same selection;
 *   - anything else, or nothing: the command waits for a click.
 */
export function seedOfSelection(doc: HalfCubeDocument, bodies: readonly FaceBody[], selection: readonly EntityRef[], lookup: FaceLookup): PressPullSeed {
  const faceRefs = selection.filter((r): r is Extract<EntityRef, { kind: "face" }> => r.kind === "face");
  if (faceRefs.length > 0) {
    if (faceRefs.length === 1) {
      const only = faceTarget(doc, bodies, faceRefs[0]!, lookup);
      if (only.kind === "fillet") return { kind: "fillet", fillet: only.fillet, corner: only.corner };
    }
    const chosen: ChosenFace[] = [];
    for (const ref of faceRefs) {
      const stored = lookup(ref.bodyId, ref.faceId);
      if (!stored) continue;
      if (chosen.length > 0 && chosen[0]!.face.body !== ref.bodyId) continue;
      if (chosen.some((c) => c.face.face === stored.name)) continue;
      chosen.push({ face: { body: ref.bodyId, face: stored.name }, plane: planeOf(stored.plane) });
    }
    return chosen.length > 0 ? { kind: "faces", chosen } : { kind: "pick" };
  }
  if (selection.some((r) => r.kind === "profile" || r.kind === "sketch")) return { kind: "extrude" };
  return { kind: "pick" };
}
