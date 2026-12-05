// The rules of the step kind "offsetFace": faces of one body moved along their normals by a distance. The command "Drücken/Ziehen"
// makes the same step (`tool` only names it and chooses its icon). The body keeps its id and is changed in place. The twin of the engine's check
// (engine/src/features/offset_face.cpp).
import type { OffsetFaceFeature } from "../types.ts";
import { faceParts, lengthUnitProblems, partsOfOneBodyProblems } from "./parts.ts";
import { faceRefs } from "./refs.ts";
import { defineKind } from "./types.ts";

export const offsetFaceRules = defineKind<OffsetFaceFeature>({
  type: "offsetFace",
  refs: (feature) => faceRefs("faces", feature.faces, true),
  // Positive moves the faces out of the material, negative into it; 0 moves nothing.
  fieldSigns: { distance: "nonZero" },
  problems: (feature, check) => [
    ...partsOfOneBodyProblems("faces", faceParts(feature.faces), check, feature.id),
    ...lengthUnitProblems(feature.distance, "distance", check, feature.id),
  ],
});
