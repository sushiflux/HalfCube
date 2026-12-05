// The rules of the step kind "replaceFace": planar faces of one body replaced by a target surface, the body extended up to it or cut back to it.
// The body keeps its id and is changed in place. The twin of the engine's check (engine/src/features/replace_face.cpp).
import type { ReplaceFaceFeature } from "../types.ts";
import { faceParts, partsOfOneBodyProblems } from "./parts.ts";
import { faceRefs, geomRef } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

export const replaceFaceRules = defineKind<ReplaceFaceFeature>({
  type: "replaceFace",
  // The target is a face of a body (any surface) or a plane; it is checked as a plane, which takes origin planes, construction planes and body faces.
  refs: (feature): StepRef[] => [...faceRefs("faces", feature.faces, true), geomRef("target", feature.target, "plane")],
  problems: (feature, check) => partsOfOneBodyProblems("faces", faceParts(feature.faces), check, feature.id),
});
