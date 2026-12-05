// The step kind "scale": bodies scaled about a point, with one factor for all axes or one per axis. Each body keeps its id and is changed in place.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/scale.ts), which the document check and the engine twin share;
// the descriptor adds what only the app has: the icon, the toolbar entry and the commands. The values of a new step (the origin as the reference
// point, one factor of 2) are those of start.ts; the dialog is in Dialog.tsx and its window wiring in ui.tsx.
import type { ScaleFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineScaleCommands } from "./commands.ts";
import { SCALE_GLYPH } from "./spec.ts";

export default defineStepFromRules<ScaleFeature>("scale", SCALE_GLYPH, {
  // The group "Ändern" shows this tool in its menu (at most four buttons: Drücken/Ziehen, Abrunden, Fase, Schale; the rest go into the menu).
  toolbar: { group: "modify", rank: 50, button: false, repeatable: true, label: (t) => t("steps.scale.toolLabel"), tip: (t) => t("steps.scale.toolTip") },
  defineCommands: defineScaleCommands,
});
