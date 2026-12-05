// The step kind "align": moves bodies so that one piece of geometry lies on another: a plane on a plane (the
// faces meet, or point the same way with "flip"), an axis on an axis, a point on a point (a move only). The bodies move as little as possible: they
// turn about the "from" geometry and then slide. With "copy" the bodies stay and a copy of each is moved; the copies are new bodies listed by the step.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/align.ts), which the document check and the engine twin share; the
// descriptor adds what only the app has: the icon, the toolbar entry and the commands. The dialog is Dialog.tsx, its wiring to the window ui.tsx.
import type { AlignFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineAlignCommands } from "./commands.ts";

export default defineStepFromRules<AlignFeature>("align", "fnAlign", {
  // The group "Ändern" shows this tool in its menu (at most four buttons: Drücken/Ziehen, Abrunden, Fase, Schale; the rest go into the menu).
  toolbar: { group: "modify", rank: 130, button: false, repeatable: true, label: (t) => t("steps.align.toolLabel"), tip: (t) => t("steps.align.toolTip") },
  defineCommands: defineAlignCommands,
});
