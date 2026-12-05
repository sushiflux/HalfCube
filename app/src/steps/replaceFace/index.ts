// The step kind "replaceFace": planar faces of one body replaced by a target surface, the body extended up to it or cut back to it along the faces'
// normals.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/replaceFace.ts), which the document check and the engine twin share;
// the descriptor adds what only the app has: the icon, the toolbar entry and the commands. A new step starts with the faces that are selected and no
// target (start.ts).
import type { ReplaceFaceFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineReplaceFaceCommands } from "./commands.ts";
import { REPLACE_FACE_GLYPH, REPLACE_FACE_RANK } from "./spec.ts";

export default defineStepFromRules<ReplaceFaceFeature>("replaceFace", REPLACE_FACE_GLYPH, {
  // The group "Ändern" shows this tool in its menu (at most four buttons: Drücken/Ziehen, Abrunden, Fase, Schale; the rest go into the menu).
  toolbar: { group: "modify", rank: REPLACE_FACE_RANK, button: false, repeatable: true, label: (t) => t("steps.replaceFace.toolLabel"), tip: (t) => t("steps.replaceFace.toolTip") },
  defineCommands: defineReplaceFaceCommands,
});
