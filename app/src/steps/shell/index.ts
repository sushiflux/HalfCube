// The step kind "shell": hollows a body out to walls of one thickness, open at the chosen faces.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/shell.ts), which the document check and the engine twin share; the
// descriptor adds what only the app has: the icon, the toolbar entry and the commands. The values of a new step (a wall of 10 mm, into the body) are
// those of start.ts; the dialog and its wiring to the window are ui.tsx.
import type { ShellFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineShellCommands } from "./commands.ts";
import { SHELL_GLYPH, SHELL_RANK } from "./spec.ts";

export default defineStepFromRules<ShellFeature>("shell", SHELL_GLYPH, {
  // The group "Ändern" shows this tool as a button (at most four buttons: Drücken/Ziehen, Abrunden, Fase, Schale; the rest go into the menu).
  toolbar: { group: "modify", rank: SHELL_RANK, button: true, repeatable: true, label: (t) => t("steps.shell.toolLabel"), tip: (t) => t("steps.shell.toolTip") },
  defineCommands: defineShellCommands,
});
