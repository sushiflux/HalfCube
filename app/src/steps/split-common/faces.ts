// The faces a split face or a silhouette split names, against what the 3D view shows while its dialog is open. The preview shows the body as the step
// leaves it, so a chosen face is in pieces there (<name>#1, <name>#2 by position, the engine's piece rule), while the step stores the names of the body
// BEFORE it. A split cuts only the faces it names, so every piece in the preview whose base is a chosen name stands for that chosen face, and every
// other face of the preview has the name the step can store (also a piece an earlier step made: it is no piece of a chosen name). A chosen name that
// went into another face when faces of the body became one (BodyFace.absorbed) is shown on that face, as the engine finds it. Pure functions, run in
// Node; the command owns the choice and the view.
import type { BodyFaceRef } from "../../document/types.ts";
import type { BodyView } from "../../model/editors.ts";
import { storedFaceName } from "../common/part-name.ts";
import type { Feature } from "../../document/types.ts";

/** Whether `candidate` is a piece of `name`: the name followed by one or more groups # plus a number (f2:end#1, f2:end#1#2; not f2:end1). */
export function isPieceName(candidate: string, name: string): boolean {
  return candidate.length > name.length && candidate.startsWith(name) && /^(#\d+)+$/.test(candidate.slice(name.length));
}

/** Whether a face of the view is the chosen face itself or one of its pieces. */
export const standsFor = (shown: string, chosen: string): boolean => shown === chosen || isPieceName(shown, chosen);

/** The part of a shown body the translation reads. */
export type ShownBody = Pick<BodyView, "id" | "preview" | "faces">;

/**
 * The faces of a shown body a stored face name finds, by the engine's rule for a reference (naming/resolve.hpp): the face of that name; else every
 * piece of it; else every face that took the name or a piece of it up when faces of the body became one (BodyFace.absorbed, which older engines
 * leave out: then nothing is found there). Face indices into `body.faces`, rising.
 */
export function facesFor(body: ShownBody, chosen: string): number[] {
  const where = (test: (f: ShownBody["faces"][number]) => boolean): number[] =>
    body.faces.flatMap((f, faceId) => (test(f) ? [faceId] : []));
  const exact = where((f) => f.name === chosen);
  if (exact.length > 0) return exact;
  const pieces = where((f) => isPieceName(f.name, chosen));
  if (pieces.length > 0) return pieces;
  return where((f) => (f.absorbed ?? []).some((a) => a === chosen || isPieceName(a, chosen)));
}

/** Whether the face `faceId` of a shown body stands for one of the chosen faces: by its own name (itself or a piece) or because it is what the chosen name finds. */
export function showsChosen(bodies: readonly ShownBody[], bodyId: string, faceId: number, chosen: readonly BodyFaceRef[], name: string | null = null): boolean {
  const body = bodies.find((b) => b.id === bodyId);
  return chosen.some(
    (c) => c.body === bodyId && ((name !== null && standsFor(name, c.face)) || (body !== undefined && facesFor(body, c.face).includes(faceId))),
  );
}

/** The name a face of the view has (its reference name where it has a shorter one), as a step stores it; preview bodies included. */
export function shownFaceName(bodies: readonly ShownBody[], bodyId: string, faceId: number, timeline: readonly Feature[]): string | null {
  const face = bodies.find((b) => b.id === bodyId)?.faces[faceId];
  return face ? storedFaceName(face.refName ?? face.name, timeline) : null;
}

export type FaceToggle = { faces: BodyFaceRef[]; change: "added" | "removed" } | { refusal: "otherBody" };

/**
 * A click on a face of the view: the chosen face it stands for (itself, one of its pieces in the preview, or the face a chosen name went into, which
 * needs `at`: the shown bodies and the clicked face) leaves the choice, any other face joins it. The faces of one step belong to one body: a face of
 * another body is refused while something is chosen.
 */
export function toggledFaces(chosen: readonly BodyFaceRef[], clicked: BodyFaceRef, at?: { bodies: readonly ShownBody[]; faceId: number }): FaceToggle {
  const hit = chosen.find((c) => c.body === clicked.body && (standsFor(clicked.face, c.face) || (at !== undefined && showsChosen(at.bodies, c.body, at.faceId, [c]))));
  if (hit) return { faces: chosen.filter((c) => c !== hit), change: "removed" };
  if (chosen.length > 0 && chosen[0]!.body !== clicked.body) return { refusal: "otherBody" };
  return { faces: [...chosen, clicked], change: "added" };
}

/**
 * The faces of the view that show the chosen ones (each chosen face, all of its pieces in the preview, or the faces its name went into), for the
 * selection look.
 */
export function shownFacesOf(bodies: readonly ShownBody[], chosen: readonly BodyFaceRef[]): { kind: "face"; bodyId: string; faceId: number }[] {
  const out: { kind: "face"; bodyId: string; faceId: number }[] = [];
  for (const body of bodies) {
    const mine = chosen.filter((c) => c.body === body.id);
    if (mine.length === 0) continue;
    const found = new Set(mine.flatMap((c) => facesFor(body, c.face)));
    body.faces.forEach((f, faceId) => {
      const name = f.refName ?? f.name;
      if (found.has(faceId) || mine.some((c) => standsFor(name, c.face))) out.push({ kind: "face", bodyId: body.id, faceId });
    });
  }
  return out;
}
