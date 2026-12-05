// The rules of the step kind "draft": faces of one body tilted by an angle against a pull direction about the line where they meet the neutral plane
//. The body keeps its id and is changed in place. The twin of the engine's check (engine/src/features/draft.cpp).
//
// The angle is greater than -90 and less than 90 degrees and not 0 (a draft of 0 tilts nothing); the second angle of a two-sided draft may be 0 (that
// side then stays as it is) but has the same range.
import type { DraftFeature, Quantity } from "../types.ts";
import { directionWant } from "./geom-ref.ts";
import { angleUnitProblems, faceParts, partsOfOneBodyProblems } from "./parts.ts";
import { faceRefs, geomRef } from "./refs.ts";
import type { StepCheck, StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

/** The largest angle (deg) a draft may have, excluded: a face at 90 degrees to the pull direction is no draft. */
export const DRAFT_ANGLE_LIMIT_DEG = 90;

/** An angle outside the open range from -90 to 90 degrees (the engine's check of the field). Only for a number: a unit that is not deg is said by angleUnitProblems. */
function rangeProblems(q: Quantity, field: string, check: StepCheck, step: string, nonZero: boolean): string[] {
  if (!Number.isFinite(q.value)) return [];
  if (nonZero && q.value === 0) return [`${check.path}.${field}.value (${step}) is 0; a draft of 0 degrees tilts nothing, so the angle must not be 0.`];
  if (Math.abs(q.value) >= DRAFT_ANGLE_LIMIT_DEG) {
    return [`${check.path}.${field}.value (${step}) is ${q.value} degrees; a draft angle is greater than -${DRAFT_ANGLE_LIMIT_DEG} and less than ${DRAFT_ANGLE_LIMIT_DEG}${nonZero ? " and not 0" : ""}.`];
  }
  return [];
}

export const draftRules = defineKind<DraftFeature>({
  type: "draft",
  refs: (feature): StepRef[] => [
    ...faceRefs("faces", feature.faces, true),
    // The pull direction is a plane (its normal) or an axis or a straight edge (its direction); the neutral plane is a plane.
    geomRef("pull", feature.pull, directionWant(feature.pull)),
    geomRef("neutral", feature.neutral, "plane"),
  ],
  fieldSigns: { angle: "nonZero" },
  problems: (feature, check) => [
    ...partsOfOneBodyProblems("faces", faceParts(feature.faces), check, feature.id),
    ...angleUnitProblems(feature.angle, "angle", check, feature.id),
    ...rangeProblems(feature.angle, "angle", check, feature.id, true),
    ...(feature.twoSided
      ? [...angleUnitProblems(feature.twoSided.angle2, "twoSided.angle2", check, feature.id), ...rangeProblems(feature.twoSided.angle2, "twoSided.angle2", check, feature.id, false)]
      : []),
  ],
});
