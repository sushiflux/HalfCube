// The step kind "thicken": faces of a body turned into a solid of a thickness (outside, inside or half to each side), either as a new body or joined
// to, cut from or intersected with existing ones.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/thicken.ts), which the document check and the engine twin share;
// the descriptor adds what only the app has: the icon, the toolbar entry and the commands. The values of a new step (10 mm, outside, a new
// body) are those of start.ts.
import type { ThickenFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineThickenCommands } from "./commands.ts";
import { THICKEN_GLYPH, THICKEN_RANK } from "./spec.ts";

export default defineStepFromRules<ThickenFeature>("thicken", THICKEN_GLYPH, {
  // In the menu of the group "Erstellen" (no button of its own: the group keeps its few most used tools as buttons).
  toolbar: { group: "create", rank: THICKEN_RANK, button: false, repeatable: true, label: (t) => t("steps.thicken.toolLabel"), tip: (t) => t("steps.thicken.toolTip") },
  defineCommands: defineThickenCommands,
});
