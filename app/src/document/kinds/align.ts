// The rules of the step kind "align": bodies moved so that one piece of geometry (a plane, an axis or a point) comes to lie on another of the same kind
//. Copies as with a move step: bodies that no field names, listed by the components as created by the step. The twin of the
// engine's check (engine/src/features/move.cpp, AlignKind).
import type { AlignFeature } from "../types.ts";
import { alignWant } from "./geom-ref.ts";
import { copyCountProblems } from "./move.ts";
import { distinctBodiesProblems } from "./parts.ts";
import { bodyRefs, geomRef } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

export const alignRules = defineKind<AlignFeature>({
  type: "align",
  // `from` tells what is aligned (a plane, an axis or a point); `to` must be of the same kind.
  refs: (feature): StepRef[] => [
    ...bodyRefs("objects", feature.objects, !feature.copy),
    geomRef("from", feature.from, alignWant(feature.from)),
    geomRef("to", feature.to, alignWant(feature.from)),
  ],
  makesListedBodies: (feature) => feature.copy,
  problems: (feature, check) => [...distinctBodiesProblems("objects", feature.objects, check, feature.id), ...copyCountProblems("Align", feature, check)],
});
