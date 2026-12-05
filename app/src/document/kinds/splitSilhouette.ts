// The rules of the step kind "splitSilhouette": faces split along their silhouette seen from a direction. Exactly one of `faces`
// (those faces of one body) and `body` (every face of it). The body keeps its id, stays one solid and is changed in place. The twin of the engine's check
// (engine/src/features/split_silhouette.cpp).
import type { SplitSilhouetteFeature } from "../types.ts";
import { directionWant } from "./geom-ref.ts";
import { faceParts, partsOfOneBodyProblems } from "./parts.ts";
import { bodyRef, faceRefs, geomRef } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

export const splitSilhouetteRules = defineKind<SplitSilhouetteFeature>({
  type: "splitSilhouette",
  refs: (feature): StepRef[] => [
    ...(feature.faces ? faceRefs("faces", feature.faces, true) : []),
    ...(feature.body !== undefined ? [bodyRef("body", feature.body, true)] : []),
    geomRef("direction", feature.direction, directionWant(feature.direction)),
  ],
  problems: (feature, check) => {
    const out: string[] = [];
    if ((feature.faces !== undefined) === (feature.body !== undefined)) {
      out.push(`${check.path} (${feature.id}) has ${feature.body !== undefined ? "both faces and body" : "neither faces nor body"}; a silhouette split has exactly one of them.`);
    }
    if (feature.faces) out.push(...partsOfOneBodyProblems("faces", faceParts(feature.faces), check, feature.id));
    return out;
  },
});
