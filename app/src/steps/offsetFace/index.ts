// The step kind "offsetFace": faces of one body moved along their normals by a distance, the neighbouring faces growing or shrinking with them // "Körper ändern"). The command "Drücken/Ziehen" writes the same step; its field `tool` only names the step and chooses
// its icon.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/offsetFace.ts), which the document check and the engine twin share;
// the descriptor adds what only the app has: the icon, the toolbar entry and the commands. The values of a new step (10 mm out of the material) are
// those of start.ts.
import type { OffsetFaceFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineOffsetFaceCommands } from "./commands.ts";
import { glyphOfTool, OFFSET_FACE_GLYPH, OFFSET_FACE_RANK } from "./spec.ts";

export default defineStepFromRules<OffsetFaceFeature>("offsetFace", OFFSET_FACE_GLYPH, {
  // The step looks like push/pull in the timeline when the command Drücken/Ziehen made it; the toolbar tool is the kind's own.
  glyphOf: (feature) => glyphOfTool(feature.tool),
  // The group "Ändern" shows this tool in its menu (at most four buttons: Drücken/Ziehen, Abrunden, Fase, Schale; the rest go into the menu).
  toolbar: { group: "modify", rank: OFFSET_FACE_RANK, button: false, repeatable: true, label: (t) => t("steps.offsetFace.toolLabel"), tip: (t) => t("steps.offsetFace.toolTip") },
  defineCommands: defineOffsetFaceCommands,
});
