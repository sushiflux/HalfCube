// The step kind "revolve": closed areas of a sketch turned about an axis into a body, either as a new body or joined to, cut from or
// intersected with existing ones.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/revolve.ts), which the document check and the engine twin
// share; the descriptor adds what only the app has: the icon (the existing function symbol fnRevolve), the toolbar entry and the commands.
// The values of a new step (a full turn) are those of revolve-start.ts.
import type { RevolveFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineRevolveCommands } from "./commands.ts";

export default defineStepFromRules<RevolveFeature>("revolve", "fnRevolve", {
  // One of the four buttons of the group "Erstellen", after the extrusion at 20.
  toolbar: { group: "create", rank: 30, button: true, repeatable: true, label: (t) => t("steps.revolve.toolLabel"), tip: (t) => t("steps.revolve.toolTip") },
  defineCommands: defineRevolveCommands,
});
