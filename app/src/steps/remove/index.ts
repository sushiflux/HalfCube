// The step kind "remove": takes bodies away from this point of the timeline on. The steps that made the bodies
// stay in the timeline; undoing the remove, switching it off or rolling the timeline back before it gives the bodies back unchanged.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/remove.ts), which the document check and the engine twin share;
// the descriptor adds what only the app has: the icon, the toolbar entry and the commands. The commands of the two tools beside it, "Löschen"
// (body.delete) and "Alle berechnen" (model.recomputeAll), are defined here too: they have no step kind of their own.
import type { RemoveFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineRemoveCommands } from "./commands.ts";
import { REMOVE_GLYPH, REMOVE_RANK } from "./spec.ts";

export default defineStepFromRules<RemoveFeature>("remove", REMOVE_GLYPH, {
  // The group "Ändern" shows this tool in its menu (at most four buttons: Drücken/Ziehen, Abrunden, Fase, Schale; the rest go into the menu).
  toolbar: { group: "modify", rank: REMOVE_RANK, button: false, repeatable: true, label: (t) => t("steps.remove.toolLabel"), tip: (t) => t("steps.remove.toolTip") },
  defineCommands: defineRemoveCommands,
});
