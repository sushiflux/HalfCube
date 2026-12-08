// The step kind "constructionAxis": an axis later steps build on (a revolution's axis, an angled plane's axis, a pattern direction). No body; its
// axis is what the engine reports in StepStatus.datum. What it needs is answered by its rules (document/kinds/constructionAxis.ts).
//
// Its two tools (through a round face, along a straight edge) are tools of the register (screens/main/toolbar/construction.ts), like those of
// the construction plane. Each method has its own symbol (construction-common/glyphs.ts); the kind's own is that of the first method, which a step being made shows until it is in the document.
import type { ConstructionAxisFeature } from "../../document/types.ts";
import { defineConstructionAxisCommands } from "../construction-common/commands.ts";
import { DATUM_GLYPH, glyphOfDatumKind } from "../construction-common/glyphs.ts";
import { defineStepFromRules } from "../from-rules.ts";

const FAMILY_GLYPH = DATUM_GLYPH.edge;

export default defineStepFromRules<ConstructionAxisFeature>("constructionAxis", DATUM_GLYPH.faceAxis, {
  // Each way has its own symbol, read by the definition's kind together with the step type.
  glyphOf: (feature) => glyphOfDatumKind("constructionAxis", feature.definition.kind) ?? FAMILY_GLYPH,
  defineCommands: defineConstructionAxisCommands,
});
