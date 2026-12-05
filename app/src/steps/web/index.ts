// The step kind "web": one wall per chosen curve of a sketch (the curves need not make a chain), each growing until it meets the body, joined to it one after the other. What the kind makes, works on and needs is answered by its rules (document/kinds/web.ts); the descriptor adds the icon, the
// toolbar entry and the commands. The dialog, the command and the scripted commands are shared with the other wall kind (steps/wall-common/).
import type { WebFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineWallCommands } from "../wall-common/commands.ts";
import { WALLS } from "../wall-common/spec.ts";

const spec = WALLS.web;

export default defineStepFromRules<WebFeature>("web", spec.glyph, {
  // In the menu of the group "Erstellen" (no button of its own: the group keeps its few most used tools as buttons).
  toolbar: { group: "create", rank: spec.rank, button: false, repeatable: true, label: (t) => t("steps.web.toolLabel"), tip: (t) => t("steps.web.toolTip") },
  defineCommands: defineWallCommands("web"),
});
