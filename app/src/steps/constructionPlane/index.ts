// The step kind "constructionPlane": a plane later steps build on (a sketch's plane, an angled plane's reference, the plane of a mirror). No
// body; its plane is what the engine reports in StepStatus.datum. What it needs is answered by its rules (document/kinds/constructionPlane.ts).
//
// It has no toolbar slot of its own: its three tools (offset, angle, midplane) are tools of the register (screens/main/toolbar/construction.ts),
// each starting the command with its method, because a kind's slot is one tool and the repeat key would remember the kind instead of the method.
// Each method has its own symbol (construction-common/glyphs.ts); the kind's own is that of the first method, which a step being made shows until it is in the document.
import type { ConstructionPlaneFeature } from "../../document/types.ts";
import { defineConstructionPlaneCommands } from "../construction-common/commands.ts";
import { DATUM_GLYPH } from "../construction-common/glyphs.ts";
import { defineStepFromRules } from "../from-rules.ts";

const FAMILY_GLYPH = DATUM_GLYPH.offset;

export default defineStepFromRules<ConstructionPlaneFeature>("constructionPlane", DATUM_GLYPH.offset, {
  // The ways of Block 6 show the family symbol until they get their own (package P2-B6).
  glyphOf: (feature) => (Object.hasOwn(DATUM_GLYPH, feature.definition.kind) ? DATUM_GLYPH[feature.definition.kind as keyof typeof DATUM_GLYPH] : FAMILY_GLYPH),
  defineCommands: defineConstructionPlaneCommands,
});
