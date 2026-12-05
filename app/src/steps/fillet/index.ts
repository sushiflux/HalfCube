// The step kind "fillet": rounds edges of one body in sets with their own radius. The body keeps its id and
// is changed in place; the faces the fillet makes are named after the edges and corners they replace.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/fillet.ts), which the document check and the engine twin share; the
// descriptor adds what only the app has: the icon, the toolbar entry and the commands. The values of a new step (one set, 10 mm, nothing chosen) are
// those of start.ts; the dialog is in Dialog.tsx and its window wiring in ui.tsx. What "Drücken/Ziehen" asks of a fillet face is in describe.ts.
import type { FilletFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineFilletCommands } from "./commands.ts";
import { FILLET_GLYPH, FILLET_RANK } from "./spec.ts";

export default defineStepFromRules<FilletFeature>("fillet", FILLET_GLYPH, {
  // The group "Ändern" shows this tool as a button (at most four buttons: Drücken/Ziehen, Abrunden, Fase, Schale; the rest go into the menu).
  toolbar: { group: "modify", rank: FILLET_RANK, button: true, repeatable: true, label: (t) => t("steps.fillet.toolLabel"), tip: (t) => t("steps.fillet.toolTip") },
  defineCommands: defineFilletCommands,
});
