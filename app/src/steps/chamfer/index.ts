// The step kind "chamfer": cuts off edges of one body in sets with their own distances.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/chamfer.ts), which the document check and the engine twin share; the
// descriptor adds what only the app has: the icon, the toolbar entry and the commands. The values of a new step (10 mm on both faces, one set) are those
// of start.ts. The dialog, the clicks in the view and the engine preview are in ui.tsx and command.ts.
import type { ChamferFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineChamferCommands } from "./commands.ts";
import { CHAMFER_GLYPH, CHAMFER_RANK } from "./spec.ts";

export default defineStepFromRules<ChamferFeature>("chamfer", CHAMFER_GLYPH, {
  // The group "Ändern" shows this tool as a button (at most four buttons: Drücken/Ziehen, Abrunden, Fase, Schale; the rest go into the menu).
  toolbar: { group: "modify", rank: CHAMFER_RANK, button: true, repeatable: true, label: (t) => t("steps.chamfer.toolLabel"), tip: (t) => t("steps.chamfer.toolTip") },
  defineCommands: defineChamferCommands,
});
