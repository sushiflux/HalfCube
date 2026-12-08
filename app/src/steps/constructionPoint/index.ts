// The step kind "constructionPoint": a point later steps build on (a point of an axis through two points or of a plane through three). No body;
// its point is what the engine reports in StepStatus.datum. What it needs is answered by its rules (document/kinds/constructionPoint.ts).
//
// Its one tool (a point at a corner) is a tool of the register (screens/main/toolbar/construction.ts), like those of the construction planes
// and axes. Each way has its own symbol (construction-common/glyphs.ts); a point at a corner has the sign of the sketch point.
import type { ConstructionPointFeature } from "../../document/types.ts";
import { defineConstructionPointCommands } from "../construction-common/commands.ts";
import { DATUM_GLYPH, glyphOfDatumKind } from "../construction-common/glyphs.ts";
import { defineStepFromRules } from "../from-rules.ts";

export default defineStepFromRules<ConstructionPointFeature>("constructionPoint", DATUM_GLYPH.vertex, {
  // Each way has its own symbol, read by the definition's kind together with the step type (alongPath is also the kind of a plane).
  glyphOf: (feature) => glyphOfDatumKind("constructionPoint", feature.definition.kind) ?? DATUM_GLYPH.vertex,
  defineCommands: defineConstructionPointCommands,
});
