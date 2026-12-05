// The rules of the step kind "coil": a helix or flat spiral with a cross-section swept along it, standing on a plane the user chose
//. Which two of revolutions, height and pitch count is the coilType's business, so only the values that are always
// above 0 have a sign rule; the height may be 0 (a flat spiral) and is checked in `problems`.
import type { CoilFeature } from "../types.ts";
import { planeRef } from "./refs.ts";
import { defineKind } from "./types.ts";

/** The most turns a coil has: the engine approximates the helix in pieces and gives up beyond that (engine/src/features/coil_ops.hpp, kMaxRevolutions). */
export const MAX_COIL_REVOLUTIONS = 100;
/** The cone angle of a coil lies strictly between these (degrees, absolute value); the engine refuses a steeper cone. */
export const MAX_COIL_ANGLE_DEG = 89;

export const coilRules = defineKind<CoilFeature>({
  type: "coil",
  refs: (feature) => [planeRef("plane", feature.plane)],
  operation: (feature) => feature,
  fieldSigns: { diameter: "positive", revolutions: "positive", pitch: "positive", sectionSize: "positive" },
  plainLengths: ["center.x", "center.y"],
  // The twin of the engine's checks (engine/src/features/coil.cpp): a coil with a height has one that is not 0 (a negative height goes against the
  // plane normal); the number of turns and the cone angle have limits.
  problems: (feature, check) => {
    const out: string[] = [];
    const usesHeight = feature.coilType === "revolutionsHeight" || feature.coilType === "heightPitch";
    if (usesHeight && feature.height.value === 0) out.push(`${check.path}.height (${feature.id}) is 0 mm; a coil that is not a spiral needs a height (a negative one goes against the plane normal).`);
    const turns = feature.coilType === "heightPitch" ? Math.abs(feature.height.value) / feature.pitch.value : feature.revolutions.value;
    if (feature.coilType !== "heightPitch" || feature.pitch.value > 0) {
      if (turns > MAX_COIL_REVOLUTIONS) out.push(`${check.path}.revolutions (${feature.id}) is ${turns}; a coil has at most ${MAX_COIL_REVOLUTIONS} revolutions.`);
    }
    if (feature.coilType !== "spiral" && !(Math.abs(feature.angle.value) < MAX_COIL_ANGLE_DEG)) {
      out.push(`${check.path}.angle (${feature.id}) is ${feature.angle.value} degrees; the cone angle of a coil lies between -${MAX_COIL_ANGLE_DEG} and ${MAX_COIL_ANGLE_DEG} degrees.`);
    }
    return out;
  },
});
