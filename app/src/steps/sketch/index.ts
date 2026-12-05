// The step kind "sketch": a set of points, lines, circles, dimensions and constraints on a plane. It makes no body.
//
// The steps it needs (the step that makes the body of its face and the step the face name starts with, the construction plane, the bodies
// its projections come from) come from its rules (document/kinds/sketch.ts).
import { defineSketchCommands } from "../../commands/builtin-sketch.ts";
import type { SketchFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { sketchSubSteps } from "./sub-steps.ts";

export default defineStepFromRules<SketchFeature>("sketch", "pencil", {
  // A failed sketch shows in the browser tree at no body, as before: its face body is the sketch's base, not something it works on.
  affectedBodies: () => [],
  subSteps: sketchSubSteps,
  defineCommands: defineSketchCommands,
});
