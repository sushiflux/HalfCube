// The step kind "pipe": a round, square or triangular cross-section swept along a path chain (curves of sketches and edges of bodies), solid or
// hollow, made in one dialog without a sketch of its own. What the kind makes, works on and needs is answered by its rules
// (document/kinds/pipe.ts); the descriptor adds the toolbar entry and the commands.
import type { PipeFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { definePipeCommands } from "./commands.ts";

/** The toolbar rank in the group "Erstellen": after the coil (70). */
export const PIPE_RANK = 71;

export default defineStepFromRules<PipeFeature>("pipe", "fnPipe", {
  // In the menu of the group "Erstellen" (no button of its own: the group keeps its few most used tools as buttons).
  toolbar: { group: "create", rank: PIPE_RANK, button: false, repeatable: true, label: (t) => t("steps.pipe.toolLabel"), tip: (t) => t("steps.pipe.toolTip") },
  defineCommands: definePipeCommands,
});
