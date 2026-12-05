// The rules of the step kind "torus": a torus whose centre lies on a plane the user chose, its axis along the plane normal.
import type { TorusFeature } from "../types.ts";
import { planeRef } from "./refs.ts";
import { defineKind } from "./types.ts";

export const torusRules = defineKind<TorusFeature>({
  type: "torus",
  refs: (feature) => [planeRef("plane", feature.plane)],
  operation: (feature) => feature,
  fieldSigns: { majorDiameter: "positive", minorDiameter: "positive" },
  plainLengths: ["center.x", "center.y"],
  // The twin of the engine's check: a tube as wide as the ring (or wider) closes the hole of the ring or crosses itself, so there is no solid torus.
  problems: (feature, check) =>
    feature.minorDiameter.value < feature.majorDiameter.value
      ? []
      : [`${check.path}.minorDiameter (${feature.id}) is ${feature.minorDiameter.value} mm, not smaller than the major diameter ${feature.majorDiameter.value} mm; the tube of a torus must be thinner than its ring.`],
});
