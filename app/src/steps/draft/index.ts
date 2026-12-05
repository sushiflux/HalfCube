// The step kind "draft": faces of one body tilted against a pull direction about the line where they meet the neutral plane.
// The body keeps its id and is changed in place; tilted faces keep their names.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/draft.ts), which the document check and the engine twin share;
// the descriptor adds what only the app has: the icon, the toolbar entry and the commands. The values of a new step (the angle, nothing chosen) are
// those of start.ts; the dialog is in Dialog.tsx and its window wiring in ui.tsx.
import type { DraftFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineDraftCommands } from "./commands.ts";
import { DRAFT_GLYPH, DRAFT_RANK } from "./spec.ts";

export default defineStepFromRules<DraftFeature>("draft", DRAFT_GLYPH, {
  // The group "Ändern" shows this tool in its menu (at most four buttons: Drücken/Ziehen, Abrunden, Fase, Schale; the rest go into the menu).
  toolbar: { group: "modify", rank: DRAFT_RANK, button: false, repeatable: true, label: (t) => t("steps.draft.toolLabel"), tip: (t) => t("steps.draft.toolTip") },
  defineCommands: defineDraftCommands,
});
