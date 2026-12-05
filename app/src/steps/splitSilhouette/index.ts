// The step kind "splitSilhouette": splits faces along their silhouette seen from a direction. The body keeps
// its id, stays one solid and is changed in place.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/splitSilhouette.ts), which the document check and the engine twin
// share; the descriptor adds what only the app has: the icon, the toolbar entry and the commands. The values of a new step are those of start.ts; the
// dialog is in Dialog.tsx and its window wiring in ui.tsx.
import type { SplitSilhouetteFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineSplitSilhouetteCommands } from "./commands.ts";
import { SPLIT_SILHOUETTE_GLYPH } from "./spec.ts";

export default defineStepFromRules<SplitSilhouetteFeature>("splitSilhouette", SPLIT_SILHOUETTE_GLYPH, {
  // The group "Ändern" shows this tool in its menu (at most four buttons: Drücken/Ziehen, Abrunden, Fase, Schale; the rest go into the menu).
  toolbar: { group: "modify", rank: 110, button: false, repeatable: true, label: (t) => t("steps.splitSilhouette.toolLabel"), tip: (t) => t("steps.splitSilhouette.toolTip") },
  defineCommands: defineSplitSilhouetteCommands,
});
