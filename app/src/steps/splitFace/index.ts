// The step kind "splitFace": splits faces of one body by a plane, a face or curves. The body keeps its id,
// stays one solid and is changed in place.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/splitFace.ts), which the document check and the engine twin share;
// the descriptor adds what only the app has: the icon, the toolbar entry and the commands. The values of a new step are those of start.ts; the dialog
// is in Dialog.tsx and its window wiring in ui.tsx.
import type { SplitFaceFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineSplitFaceCommands } from "./commands.ts";
import { SPLIT_FACE_GLYPH } from "./spec.ts";

export default defineStepFromRules<SplitFaceFeature>("splitFace", SPLIT_FACE_GLYPH, {
  // The group "Ändern" shows this tool in its menu (at most four buttons: Drücken/Ziehen, Abrunden, Fase, Schale; the rest go into the menu).
  toolbar: { group: "modify", rank: 90, button: false, repeatable: true, label: (t) => t("steps.splitFace.toolLabel"), tip: (t) => t("steps.splitFace.toolTip") },
  defineCommands: defineSplitFaceCommands,
});
