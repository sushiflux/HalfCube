// The rules of the step kind "sphere": a sphere whose centre lies on a plane the user chose.
import type { SphereFeature } from "../types.ts";
import { planeRef } from "./refs.ts";
import { defineKind } from "./types.ts";

export const sphereRules = defineKind<SphereFeature>({
  type: "sphere",
  refs: (feature) => [planeRef("plane", feature.plane)],
  operation: (feature) => feature,
  fieldSigns: { diameter: "positive" },
  plainLengths: ["center.x", "center.y"],
});
