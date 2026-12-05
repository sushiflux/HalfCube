// The values of an align step as the editor holds them, and how they become the step. Numbers and references, not texts: an align has no number field.
import type { AlignFeature, GeomRef } from "../../document/types.ts";
import { INCOMPLETE, type MotionAdapter, type MotionDraft } from "../move/editor.ts";
import { alignFeature } from "./feature.ts";

export interface AlignDraft extends MotionDraft {
  /** What is aligned: a plane, an axis or a point. */
  from: GeomRef | null;
  /** Where it goes: of the same kind as `from`. */
  to: GeomRef | null;
  /** Planes: the normals point the same way instead of opposite. Axes: the direction is reversed. */
  flip: boolean;
}

/** The values of a new step: nothing chosen, the faces meet (the normals opposed). */
export function defaultAlignDraft(objects: readonly string[] = [], copy = false): AlignDraft {
  return { objects, copy, from: null, to: null, flip: false };
}

/** The draft an existing step stands for. */
export function alignDraftOf(feature: AlignFeature): AlignDraft {
  return { objects: feature.objects, copy: feature.copy, from: feature.from, to: feature.to, flip: feature.flip };
}

export const alignAdapter: MotionAdapter<AlignDraft, AlignFeature> = {
  type: "align",
  incomplete: (d) => (d.from === null ? INCOMPLETE.noFrom : d.to === null ? INCOMPLETE.noTo : null),
  feature: (id, name, d, rest) => {
    if (!d.from || !d.to) throw new Error("The align has no references to align.");
    return alignFeature({ id, name, objects: d.objects, from: d.from, to: d.to, flip: d.flip, copy: d.copy }, rest);
  },
};
