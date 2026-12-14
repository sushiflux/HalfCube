// The rules of the step kind "constructionPlane": a plane later steps can use (a sketch's plane, a mirror plane, an angle's plane). No body;
// its plane is what the engine reports in StepStatus.datum. Builds offset, angle and midplane planes, and threePoints; the definitions of
// the further ones (tangent, tangentAngle, normalToCurve, twoLines, alongPath) are checked like the engine checks them, which does not build them yet.
import type { ConstructionPlaneFeature } from "../types.ts";
import { angleUnitProblems, lengthUnitProblems } from "./parts.ts";
import { faceRef, geomRef, geomRefs } from "./refs.ts";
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
      case "tangent":
        return [faceRef("definition.face", d.face), geomRef("definition.point", d.point, "point")];
      case "tangentAngle":
        return [faceRef("definition.face", d.face), geomRef("definition.plane", d.plane, "plane")];
      case "normalToCurve":
        return [geomRef("definition.curve", d.curve, "curve"), geomRef("definition.point", d.point, "point")];
      case "twoLines":
        return [geomRef("definition.line1", d.line1, "axis"), geomRef("definition.line2", d.line2, "axis")];
      case "alongPath":
        return geomRefs("definition.path", d.path, "curve", 1);
    }
  },
  problems: (feature, check) => {
    const d = feature.definition;
    switch (d.kind) {
      case "threePoints":
        return d.points.length !== 3 ? [`${check.path}.definition.points (${feature.id}) has ${d.points.length} points; a plane through points needs 3.`] : [];
      // The units the engine's checkAngle and lengthValue ask for.
      case "angle":
      case "tangentAngle":
        return angleUnitProblems(d.angle, "definition.angle", check, feature.id);
      case "alongPath":
        return d.position.mode === "distance" ? lengthUnitProblems(d.position.distance, "definition.position.distance", check, feature.id) : [];
      case "offset":
      case "midplane":
      case "tangent":
      case "normalToCurve":
      case "twoLines":
        return [];
    }
  },
});
