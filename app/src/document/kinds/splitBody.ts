// The rules of the step kind "splitBody": a body split into several by planes, faces or other bodies. The first piece keeps the id
// of the body; the further pieces are bodies that no field of the step names: the components list them as created by the step, one body record per piece.
// The twin of the engine's check (engine/src/features/split_body.cpp).
import type { SplitBodyFeature } from "../types.ts";
import { SPLIT_BODY_TOOLS, splitToolProblems, splitToolRefs } from "./split-tool.ts";
import { bodyRef } from "./refs.ts";
import type { StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

export const splitBodyRules = defineKind<SplitBodyFeature>({
  type: "splitBody",
  refs: (feature): StepRef[] => [
    bodyRef("body", feature.body, true),
    { ref: "count", path: "tools", count: feature.tools.length, atLeast: 1, what: "tools" },
    ...feature.tools.flatMap((tool, i) => splitToolRefs(`tools[${i}]`, tool)),
  ],
  makesListedBodies: () => true,
  problems: (feature, check) => feature.tools.flatMap((tool, i) => splitToolProblems(`tools[${i}]`, tool, SPLIT_BODY_TOOLS, check, feature.id, feature.body)),
});
