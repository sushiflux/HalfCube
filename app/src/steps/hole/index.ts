// The step kind "hole": holes cut into one body, simple, counterbored or countersunk, blind (flat bottom or drill point) or through all, at the
// centres of sketch circles or on a face at two distances from two of its edges. Sizes come from the standard tables (steps/hole/standards.ts);
// a hole for a thread is made as the tap drill and carries a cosmetic thread (data only, no geometry).
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/hole.ts), which the document check and the engine twin
// share; the descriptor adds what only the app has: the icon (the existing function symbol fnHole), the toolbar entry and the commands.
import type { HoleFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineHoleCommands } from "./commands.ts";

export default defineStepFromRules<HoleFeature>("hole", "fnHole", {
  // One of the four buttons of the group "Erstellen", after the revolve at 30.
  toolbar: { group: "create", rank: 40, button: true, repeatable: true, label: (t) => t("steps.hole.toolLabel"), tip: (t) => t("steps.hole.toolTip") },
  defineCommands: defineHoleCommands,
});
