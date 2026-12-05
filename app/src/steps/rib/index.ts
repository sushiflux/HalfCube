// The step kind "rib": a wall of a thickness along open curves of a sketch, taken as one chain, that grows until it meets the body and is joined to it. What the kind makes, works on and needs is answered by its rules (document/kinds/rib.ts); the descriptor adds the icon, the
// toolbar entry and the commands. The dialog, the command and the scripted commands are shared with the other wall kind (steps/wall-common/).
import type { RibFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineWallCommands } from "../wall-common/commands.ts";
import { WALLS } from "../wall-common/spec.ts";

const spec = WALLS.rib;

export default defineStepFromRules<RibFeature>("rib", spec.glyph, {
  // In the menu of the group "Erstellen" (no button of its own: the group keeps its few most used tools as buttons).
  toolbar: { group: "create", rank: spec.rank, button: false, repeatable: true, label: (t) => t("steps.rib.toolLabel"), tip: (t) => t("steps.rib.toolTip") },
  defineCommands: defineWallCommands("rib"),
});
