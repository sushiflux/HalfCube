// The step kind "extrude": a sketch area or a planar body face pulled into a solid, either as a new body or joined into an existing one.
//
// What the kind makes, works on and needs is answered by its rules (document/kinds/extrude.ts), which the document check and the engine twin
// share; the descriptor adds what only the app has: the icon, the toolbar entry and the commands.
import type { ExtrudeFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineExtrudeCommands } from "./commands.ts";
import { EXTRUDE_DEFAULT_LENGTH, EXTRUDE_KEY_LABEL } from "./defaults.ts";

export default defineStepFromRules<ExtrudeFeature>("extrude", "fnExtrude", {
  defaults: { length: EXTRUDE_DEFAULT_LENGTH },
  // One of the most used tools of the group "Erstellen", after the new sketch.
  toolbar: { group: "create", rank: 20, button: true, repeatable: true, label: (t) => t("steps.extrude.toolLabel"), tip: (t) => t("steps.extrude.toolTip", { key: EXTRUDE_KEY_LABEL }) },
  defineCommands: defineExtrudeCommands,
});
