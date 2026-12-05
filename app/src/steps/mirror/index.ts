// The step kind "mirror": mirror images of bodies, or of what earlier steps made, at a plane, as new bodies or joined to, cut from or intersected
// with existing ones.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/mirror.ts), which the document check and the engine twin
// share; the descriptor adds what only the app has: the icon, the toolbar entry and the commands. The group "Erstellen" has its four buttons
// already, so the mirror sits in the group's menu.
import type { MirrorFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineMirrorCommands } from "./commands.ts";

export default defineStepFromRules<MirrorFeature>("mirror", "fnMirror", {
  // In the menu of "Erstellen" after the pattern (75) and before the rib (80).
  toolbar: { group: "create", rank: 77, button: false, repeatable: true, label: (t) => t("steps.mirror.toolLabel"), tip: (t) => t("steps.mirror.toolTip") },
  defineCommands: defineMirrorCommands,
});
