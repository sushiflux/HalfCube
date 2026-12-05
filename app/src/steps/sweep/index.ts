// The step kind "sweep": closed areas of a sketch moved along a path chain (curves of sketches and edges of bodies) into a body, either as a
// new body or joined to, cut from or intersected with existing ones.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/sweep.ts), which the document check and the engine twin
// share; the descriptor adds what only the app has: the icon, the toolbar entry and the commands. The values of a new step (the profile turns
// with the path, no twist, the size kept) are those of sweep-start.ts.
import type { SweepFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineSweepCommands } from "./commands.ts";

/** The toolbar rank in the group "Erstellen": after the hole at 40. */
export const SWEEP_RANK = 45;

export default defineStepFromRules<SweepFeature>("sweep", "fnSweep", {
  // In the menu of the group "Erstellen" (no button of its own: the group keeps its few most used tools as buttons).
  toolbar: { group: "create", rank: SWEEP_RANK, button: false, repeatable: true, label: (t) => t("steps.sweep.toolLabel"), tip: (t) => t("steps.sweep.toolTip") },
  defineCommands: defineSweepCommands,
});
