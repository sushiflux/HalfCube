// The step kind "pattern": copies of bodies, or of what earlier steps made, laid out in rows, around an axis or along a path, as new bodies or
// joined to, cut from or intersected with existing ones.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/pattern.ts), which the document check and the engine twin
// share; the descriptor adds what only the app has: the icon, the toolbar entry and the commands. The group "Erstellen" has its four buttons
// already, so the pattern sits in the group's menu; its symbol follows the layout of the step (glyphs.ts). The values of a new step
// (three places 10 mm apart in a row) are those of pattern-start.ts.
import type { PatternFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { definePatternCommands } from "./commands.ts";
import { PATTERN_GLYPH } from "./glyphs.ts";

// The kind's own symbol (the toolbar entry, a step still being made) is the one of the layout a new pattern starts with: rows.
export default defineStepFromRules<PatternFeature>("pattern", PATTERN_GLYPH.rectangular, {
  glyphOf: (feature) => PATTERN_GLYPH[feature.layout],
  // In the menu of "Erstellen" after the coil (70) and before the rib (80).
  toolbar: { group: "create", rank: 75, button: false, repeatable: true, label: (t) => t("steps.pattern.toolLabel"), tip: (t) => t("steps.pattern.toolTip") },
  defineCommands: definePatternCommands,
});
