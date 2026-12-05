// The rules of the step kind "splitFace": faces of one body split by a plane, a face or curves of a sketch. The body stays one
// solid with the same volume, keeps its id and is changed in place. The twin of the engine's check (engine/src/features/split_face.cpp).
import type { SplitFaceFeature } from "../types.ts";
import { faceParts, partsOfOneBodyProblems } from "./parts.ts";
import { SPLIT_FACE_TOOLS, splitToolProblems, splitToolRefs } from "./split-tool.ts";
import { faceRefs } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

export const splitFaceRules = defineKind<SplitFaceFeature>({
  type: "splitFace",
  refs: (feature): StepRef[] => [...faceRefs("faces", feature.faces, true), ...splitToolRefs("tool", feature.tool)],
  problems: (feature, check) => [
    ...partsOfOneBodyProblems("faces", faceParts(feature.faces), check, feature.id),
    ...splitToolProblems("tool", feature.tool, SPLIT_FACE_TOOLS, check, feature.id),
  ],
});
