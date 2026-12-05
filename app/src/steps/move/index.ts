// The step kind "move": moves, turns or copies bodies: along X, Y and Z, about an axis, from one point to
// another, or by a free rigid motion that the handles in the view make. With "copy" the bodies stay and a copy of each is moved; the copies are new
// bodies listed by the step.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/move.ts), which the document check and the engine twin share; the
// descriptor adds what only the app has: the icon, the toolbar entry and the commands. The dialog is Dialog.tsx, its wiring to the window ui.tsx.
import type { MoveFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineMoveCommands } from "./commands.ts";

export default defineStepFromRules<MoveFeature>("move", "fnMove", {
  // The group "Ändern" shows this tool in its menu (at most four buttons: Drücken/Ziehen, Abrunden, Fase, Schale; the rest go into the menu).
  toolbar: { group: "modify", rank: 120, button: false, repeatable: true, label: (t) => t("steps.move.toolLabel"), tip: (t) => t("steps.move.toolTip") },
  defineCommands: defineMoveCommands,
});
