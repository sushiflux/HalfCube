// The step kind "splitBody": splits a body into several by planes, faces or bodies. The first piece keeps the
// body's id; every further piece is a body the components list as made by the step.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/splitBody.ts), which the document check and the engine twin share;
// the descriptor adds what only the app has: the icon, the toolbar entry and the commands. The values of a new step are those of start.ts; the dialog
// is in Dialog.tsx and its window wiring in ui.tsx.
import type { SplitBodyFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineSplitBodyCommands } from "./commands.ts";
import { SPLIT_BODY_GLYPH } from "./spec.ts";

export default defineStepFromRules<SplitBodyFeature>("splitBody", SPLIT_BODY_GLYPH, {
  // The group "Ändern" shows this tool in its menu (at most four buttons: Drücken/Ziehen, Abrunden, Fase, Schale; the rest go into the menu).
  toolbar: { group: "modify", rank: 100, button: false, repeatable: true, label: (t) => t("steps.splitBody.toolLabel"), tip: (t) => t("steps.splitBody.toolTip") },
  defineCommands: defineSplitBodyCommands,
});
