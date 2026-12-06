// The rules of the step kind "constructionAxis": an axis later steps can use (a revolution's axis, a pattern direction). No body; its axis
// is what the engine reports in StepStatus.datum. Builds the axis through a face or along an edge, or the one through
// two points; the definitions of Block 6 (normalToFace, twoPlanes) are checked like the engine checks them, which does not build them yet.
import type { ConstructionAxisFeature } from "../types.ts";
import { edgeRef, faceRef, geomRef } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

export const constructionAxisRules = defineKind<ConstructionAxisFeature>({
  type: "constructionAxis",
  refs: (feature): StepRef[] => {
    const d = feature.definition;
    switch (d.kind) {
      case "faceAxis":
        return [faceRef("definition.face", d.face)];
      case "edge":
        return [edgeRef("definition.edge", d.edge)];
      case "twoPoints":
        return [geomRef("definition.point1", d.point1, "point"), geomRef("definition.point2", d.point2, "point")];
      case "normalToFace":
        return [faceRef("definition.face", d.face), geomRef("definition.point", d.point, "point")];
      case "twoPlanes":
        return [geomRef("definition.plane1", d.plane1, "plane"), geomRef("definition.plane2", d.plane2, "plane")];
    }
  },
});
