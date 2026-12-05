// What a click in the 3D view is for the mirror dialog: an object (a body, or the step a face stands for) or the mirror plane. Pure functions,
// run in Node; the wiring to the view is ui.tsx.
//
// A face is both: it belongs to a body (an object) and, when it is flat, it is a plane. The dialog has no "active field", so the rule is the
// order in which a mirror is made: while no object is chosen a click on a face chooses its body (or step); once an object is chosen and the plane
// is still missing, a click on a flat face chooses the plane; and Shift always chooses an object, so a second body can be added at any time.
// Origin planes and construction planes are never an object, so they are the plane whatever the state.
import type { GeomRef } from "../../document/types.ts";
import type { MirrorState } from "./mirror-command.ts";

/** The part of the dialog's state a click depends on. */
export type PickState = Pick<MirrorState, "objects" | "plane">;

/** What a click on a face does: it becomes an object, or the plane. */
export function faceClickIsPlane(state: PickState, shift: boolean): boolean {
  return !shift && state.objects.length > 0 && state.plane === null;
}

/** The kinds of entity the view offers for the mirror: faces (objects and planes), origin planes and construction geometry. */
export const MIRROR_PICK_KINDS = ["face", "plane", "construction"] as const;

/** Whether a reference is the plane already chosen, so a second click on it takes it out again. */
export const samePlane = (a: GeomRef, b: GeomRef | null): boolean => b !== null && JSON.stringify(a) === JSON.stringify(b);
