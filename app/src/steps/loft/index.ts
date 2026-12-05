// The step kind "loft" ("Erhebung"): a body through sections in order (closed areas of sketches, or a point as the first or the last), free,
// along one or two guide rails or along a centre line, either as a new body or joined to, cut from or intersected with existing ones.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/loft.ts), which the document check and the engine twin
// share; the descriptor adds what only the app has: the icon, the toolbar entry and the commands. The values of a new step (smooth, open,
// free, new body) are those of loft-start.ts.
import type { LoftFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineLoftCommands } from "./commands.ts";

/** The toolbar rank in the group "Erstellen": after the sweep at 45. */
export const LOFT_RANK = 50;

export default defineStepFromRules<LoftFeature>("loft", "fnLoft", {
  // In the menu of the group "Erstellen" (no button of its own: the group keeps its few most used tools as buttons).
  toolbar: { group: "create", rank: LOFT_RANK, button: false, repeatable: true, label: (t) => t("steps.loft.toolLabel"), tip: (t) => t("steps.loft.toolTip") },
  defineCommands: defineLoftCommands,
});
