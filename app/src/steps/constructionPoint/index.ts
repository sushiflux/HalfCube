// The step kind "constructionPoint": a point later steps build on (a point of an axis through two points or of a plane through three). No body;
// its point is what the engine reports in StepStatus.datum. What it needs is answered by its rules (document/kinds/constructionPoint.ts).
//
// Its one tool (a point at a corner) is a tool of the register (screens/main/toolbar/construction.ts), like those of the construction planes
// and axes. Its symbol is the sign of the sketch point (construction-common/glyphs.ts).
import type { ConstructionPointFeature } from "../../document/types.ts";
import { defineConstructionPointCommands } from "../construction-common/commands.ts";
import { DATUM_GLYPH } from "../construction-common/glyphs.ts";
import { defineStepFromRules } from "../from-rules.ts";

export default defineStepFromRules<ConstructionPointFeature>("constructionPoint", DATUM_GLYPH.vertex, {
  defineCommands: defineConstructionPointCommands,
});
