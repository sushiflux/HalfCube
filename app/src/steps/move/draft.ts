// The values of a move step as the editor holds them, and how they become the step. Numbers, not texts: what the dialog's fields show is the command's
// business (steps/move/form.ts). The draft keeps the values of every kind of motion at once, so switching the kind in the dialog and back loses nothing;
// only those of the chosen kind go into the step.
import type { GeomRef, MoveFeature, MoveVector, Quantity } from "../../document/types.ts";
import { INCOMPLETE, type MotionAdapter, type MotionDraft } from "./editor.ts";
import { moveFeature } from "./feature.ts";
import { FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/index.ts";
import { MOVE_DEFAULT_ANGLE, type MoveKind, type MoveTransform } from "./spec.ts";

export interface MoveDraft extends MotionDraft {
  kind: MoveKind;
  /** A translation: the three lengths (mm). */
  vector: MoveVector;
  /** A turn: the angle (degrees) about `axis`. */
  angle: Quantity;
  axis: GeomRef | null;
  /** A move from point to point. */
  from: GeomRef | null;
  to: GeomRef | null;
  /** A free motion: the 3 x 4 matrix in rows (rotation and translation, mm). */
  matrix: readonly number[];
}

const mm = (value: number): Quantity => ({ value, unit: "mm" });

/** The matrix of no motion. */
export const IDENTITY_MATRIX: readonly number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

/** The values of a new step: 10 mm along X (E106), a quarter turn, nothing chosen. */
export function defaultDraft(objects: readonly string[] = [], copy = false): MoveDraft {
  return {
    objects,
    copy,
    kind: "translate",
    vector: { x: mm(FEATURE_START_LENGTH_MM), y: mm(0), z: mm(0) },
    angle: { value: MOVE_DEFAULT_ANGLE, unit: "deg" },
    axis: null,
    from: null,
    to: null,
    matrix: IDENTITY_MATRIX,
  };
}

/** The draft an existing step stands for: the values of its own kind, the start values for the others. */
export function draftOf(feature: MoveFeature): MoveDraft {
  const base = defaultDraft(feature.objects, feature.copy);
  const t = feature.transform;
  switch (t.kind) {
    case "translate":
      return { ...base, kind: "translate", vector: t.vector };
    case "rotate":
      return { ...base, kind: "rotate", axis: t.axis, angle: t.angle };
    case "pointToPoint":
      return { ...base, kind: "pointToPoint", from: t.from, to: t.to };
    case "free":
      return { ...base, kind: "free", matrix: t.matrix };
  }
}

/** The transform the draft stands for; the draft must be complete (the adapter checks that before it asks). */
export function transformOf(d: MoveDraft): MoveTransform {
  switch (d.kind) {
    case "translate":
      return { kind: "translate", vector: d.vector };
    case "rotate":
      if (!d.axis) throw new Error("The move has no axis to turn about.");
      return { kind: "rotate", axis: d.axis, angle: d.angle };
    case "pointToPoint":
      if (!d.from || !d.to) throw new Error("The move has no points to move between.");
      return { kind: "pointToPoint", from: d.from, to: d.to };
    case "free":
      return { kind: "free", matrix: [...d.matrix] };
  }
}

export const moveAdapter: MotionAdapter<MoveDraft, MoveFeature> = {
  type: "move",
  incomplete: (d) => {
    if (d.kind === "rotate" && !d.axis) return INCOMPLETE.noAxis;
    if (d.kind === "pointToPoint" && !d.from) return INCOMPLETE.noFrom;
    if (d.kind === "pointToPoint" && !d.to) return INCOMPLETE.noTo;
    return null;
  },
  feature: (id, name, d, rest) => moveFeature({ id, name, objects: d.objects, transform: transformOf(d), copy: d.copy }, rest),
};
