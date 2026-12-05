// The rules of the step kind "box": a box standing on a plane the user chose. No
// sketch is made on the plane; it is only a placement. The centre is a position in plane coordinates (mm).
import type { BoxFeature } from "../types.ts";
import { planeRef } from "./refs.ts";
import { defineKind } from "./types.ts";

export const boxRules = defineKind<BoxFeature>({
  type: "box",
  refs: (feature) => [planeRef("plane", feature.plane)],
  operation: (feature) => feature,
  fieldSigns: { width: "positive", depth: "positive", height: "nonZero" },
  plainLengths: ["center.x", "center.y"],
});
