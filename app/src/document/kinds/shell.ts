// The rules of the step kind "shell": a body hollowed out to walls of one thickness, open at the chosen faces. The body keeps
// its id and is changed in place. No open face is allowed: a closed hollow body. The twin of the engine's check (engine/src/features/shell.cpp).
import type { ShellFeature } from "../types.ts";
import { faceParts, lengthUnitProblems, partsOfOneBodyProblems } from "./parts.ts";
import { bodyRef, faceRefs } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

/**
 * The thinnest wall (mm) the engine builds: the twin of kMinThicknessMm in engine/src/features/shell_ops.hpp (its offsets work with a tolerance of
 * 1e-6 mm). A thinner wall is a bad document for the engine, so the document check, the form and the commands refuse it before it is sent.
 */
export const MIN_SHELL_MM = 1e-3;

export const shellRules = defineKind<ShellFeature>({
  type: "shell",
  refs: (feature): StepRef[] => [bodyRef("body", feature.body, true), ...faceRefs("openFaces", feature.openFaces, false, 0)],
  fieldSigns: { thickness: "positive" },
  problems: (feature, check) => [
    ...partsOfOneBodyProblems("openFaces", faceParts(feature.openFaces), check, feature.id, feature.body),
    ...lengthUnitProblems(feature.thickness, "thickness", check, feature.id),
    // The thinnest wall the engine builds (a thickness of 0 or below is below it, like the engine's own check).
    ...(feature.thickness.value >= MIN_SHELL_MM ? [] : [`${check.path}.thickness.value (${feature.id}) is ${feature.thickness.value} mm; a shell needs a wall of at least ${MIN_SHELL_MM} mm.`]),
  ],
});
