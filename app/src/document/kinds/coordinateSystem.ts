// The rules of the step kind "coordinateSystem": an origin with three axes and three planes later steps can use one by one
// (CoordinateSystemGeomRef) and sketches can lie on (CoordinateSystemPlaneRef). No body. The engine checks such a step like this but does not
// build it yet (Block 6, package 6d), so it fails with unsupported_feature and every step on it with upstream_failed.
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
