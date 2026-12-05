// The step kind "emboss": closed areas of one sketch (also the letters of a text) raised from faces of one body or engraved into them.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/emboss.ts), which the document check and the engine twin share;
// the descriptor adds what only the app has: the icon, the toolbar entry and the commands. The values of a new step (raised by 10 mm along
// the sketch normal) are those of start.ts.
import type { EmbossFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineEmbossCommands } from "./commands.ts";
import { EMBOSS_GLYPH, EMBOSS_RANK } from "./spec.ts";

export default defineStepFromRules<EmbossFeature>("emboss", EMBOSS_GLYPH, {
  // In the menu of the group "Erstellen" (no button of its own: the group keeps its few most used tools as buttons).
  toolbar: { group: "create", rank: EMBOSS_RANK, button: false, repeatable: true, label: (t) => t("steps.emboss.toolLabel"), tip: (t) => t("steps.emboss.toolTip") },
  defineCommands: defineEmbossCommands,
});
