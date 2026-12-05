// The step kind "coil": a wire with a cross-section that runs around an axis as a helix (also conical, left or right, by turns, height or pitch)
// or as a flat spiral, standing on a plane or flat face the user chose, made in one dialog without a sketch. What the kind makes, works on and
// needs is answered by its rules (document/kinds/coil.ts); the descriptor adds the icon, the toolbar entry and the commands.
import type { CoilFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineCoilCommands } from "./commands.ts";

/** The toolbar rank in the group "Erstellen": after the primitives (60 to 63). */
export const COIL_RANK = 70;

export default defineStepFromRules<CoilFeature>("coil", "fnCoil", {
  // In the menu of the group "Erstellen" (no button of its own: the group keeps its few most used tools as buttons).
  toolbar: { group: "create", rank: COIL_RANK, button: false, repeatable: true, label: (t) => t("steps.coil.toolLabel"), tip: (t) => t("steps.coil.toolTip") },
  defineCommands: defineCoilCommands,
});
