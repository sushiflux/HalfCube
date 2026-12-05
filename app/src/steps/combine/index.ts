// The step kind "combine": tool bodies joined to, cut from or intersected with a target body, one tool after the other. The target keeps its id; the
// tools end with the step unless they are kept.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/combine.ts), which the document check and the engine twin share;
// the descriptor adds what only the app has: the icon, the toolbar entry and the commands. The values of a new step are those of start.ts.
import type { CombineFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineCombineCommands } from "./commands.ts";
import { COMBINE_GLYPH } from "./spec.ts";

export default defineStepFromRules<CombineFeature>("combine", COMBINE_GLYPH, {
  // In the menu of the group "Ändern" (the group keeps its few most used tools as buttons).
  toolbar: { group: "modify", rank: 60, button: false, repeatable: true, label: (t) => t("steps.combine.toolLabel"), tip: (t) => t("steps.combine.toolTip") },
  defineCommands: defineCombineCommands,
});
