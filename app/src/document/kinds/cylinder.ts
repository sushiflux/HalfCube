// The rules of the step kind "cylinder": a cylinder standing on a plane the user chose, its axis along the plane normal.
import type { CylinderFeature } from "../types.ts";
import { planeRef } from "./refs.ts";
import { defineKind } from "./types.ts";

export const cylinderRules = defineKind<CylinderFeature>({
  type: "cylinder",
  refs: (feature) => [planeRef("plane", feature.plane)],
  operation: (feature) => feature,
  fieldSigns: { diameter: "positive", height: "nonZero" },
  plainLengths: ["center.x", "center.y"],
});
