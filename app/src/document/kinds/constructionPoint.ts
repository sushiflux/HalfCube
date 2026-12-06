// The rules of the step kind "constructionPoint": a point later steps can use. No body; its point is what the engine reports in
// StepStatus.datum (the point at a vertex of a body). The definitions of Block 6 (at, twoCurves, threePlanes, curvePlane, alongPath) are
// checked like the engine checks them, which does not build them yet.
import type { ConstructionPointFeature } from "../types.ts";
import { lengthUnitProblems } from "./parts.ts";
import { geomRef, geomRefs, vertexRef } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

export const constructionPointRules = defineKind<ConstructionPointFeature>({
  type: "constructionPoint",
  refs: (feature): StepRef[] => {
    const d = feature.definition;
    switch (d.kind) {
      case "vertex":
        return [vertexRef("definition.vertex", d.vertex)];
      case "at":
        return [geomRef("definition.point", d.point, "point")];
      case "twoCurves":
        return [geomRef("definition.curve1", d.curve1, "curve"), geomRef("definition.curve2", d.curve2, "curve")];
      case "threePlanes":
        return geomRefs("definition.planes", d.planes, "plane", 3);
      case "curvePlane":
        return [geomRef("definition.curve", d.curve, "curve"), geomRef("definition.plane", d.plane, "plane")];
      case "alongPath":
        return geomRefs("definition.path", d.path, "curve", 1);
    }
  },
  problems: (feature, check) => {
    const d = feature.definition;
    switch (d.kind) {
      case "threePlanes":
        return d.planes.length !== 3 ? [`${check.path}.definition.planes (${feature.id}) has ${d.planes.length} planes; a point where planes meet needs 3.`] : [];
      // The unit the engine's lengthValue asks for.
      case "alongPath":
        return d.position.mode === "distance" ? lengthUnitProblems(d.position.distance, "definition.position.distance", check, feature.id) : [];
      case "vertex":
      case "at":
      case "twoCurves":
      case "curvePlane":
        return [];
    }
  },
});
