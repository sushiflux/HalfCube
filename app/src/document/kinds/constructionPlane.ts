// The rules of the step kind "constructionPlane": a plane later steps can use (a sketch's plane, a mirror plane, an angle's plane). No body;
// its plane is what the engine reports in StepStatus.datum. Builds offset, angle and midplane planes, and threePoints.
import type { ConstructionPlaneFeature } from "../types.ts";
import { geomRef, geomRefs } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

export const constructionPlaneRules = defineKind<ConstructionPlaneFeature>({
  type: "constructionPlane",
  refs: (feature): StepRef[] => {
    const d = feature.definition;
    switch (d.kind) {
      case "offset":
        return [geomRef("definition.plane", d.plane, "plane")];
      case "angle":
        return [geomRef("definition.axis", d.axis, "axis"), geomRef("definition.plane", d.plane, "plane")];
      case "midplane":
        return [geomRef("definition.plane1", d.plane1, "plane"), geomRef("definition.plane2", d.plane2, "plane")];
      case "threePoints":
        return geomRefs("definition.points", d.points, "point", 3);
    }
  },
  problems: (feature, check) =>
    feature.definition.kind === "threePoints" && feature.definition.points.length !== 3
      ? [`${check.path}.definition.points (${feature.id}) has ${feature.definition.points.length} points; a plane through points needs 3.`]
      : [],
});
