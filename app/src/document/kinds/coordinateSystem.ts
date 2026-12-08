// The rules of the step kind "coordinateSystem": an origin with three axes and three planes later steps can use one by one
// (CoordinateSystemGeomRef) and sketches can lie on (CoordinateSystemPlaneRef). No body. It is made from an origin point and two axes, or from
// three points; whether these give a coordinate system at all is the engine's answer (datum_degenerate).
import type { CoordinateSystemFeature } from "../types.ts";
import { geomRef } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

export const coordinateSystemRules = defineKind<CoordinateSystemFeature>({
  type: "coordinateSystem",
  refs: (feature): StepRef[] => {
    const d = feature.definition;
    switch (d.kind) {
      case "axes":
        return [geomRef("definition.origin", d.origin, "point"), geomRef("definition.xAxis", d.xAxis, "axis"), geomRef("definition.secondAxis", d.secondAxis, "axis")];
      case "threePoints":
        return [geomRef("definition.origin", d.origin, "point"), geomRef("definition.xPoint", d.xPoint, "point"), geomRef("definition.planePoint", d.planePoint, "point")];
    }
  },
});
