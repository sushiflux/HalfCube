// The rules of the step kind "revolve": closed sketch regions turned about an axis into a tool body (fills in what is
// still missing; the references, the body operation and the signs are stated here).
import type { RevolveFeature } from "../types.ts";
import { geomRef, profileRefs } from "./refs.ts";
import { defineKind } from "./types.ts";

export const revolveRules = defineKind<RevolveFeature>({
  type: "revolve",
  refs: (feature) => [...profileRefs("profiles", feature.profiles), geomRef("axis", feature.axis, "axis")],
  operation: (feature) => feature,
  // The angle is a direction as well as a size (the sign), but never 0.
  fieldSigns: { angle: "nonZero" },
});
