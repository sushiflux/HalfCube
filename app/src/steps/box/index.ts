// The step kind "box": a solid standing on a plane or flat face the user chose, made in one dialog without a sketch. What the kind makes, works on
// and needs is answered by its rules (document/kinds/box.ts); the descriptor adds the icon, the toolbar entry and the commands.
import type { BoxFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { definePrimitiveCommands } from "../primitive-common/commands.ts";
import { PRIMITIVES } from "../primitive-common/spec.ts";

const spec = PRIMITIVES.box;

export default defineStepFromRules<BoxFeature>("box", spec.glyph, {
  // In the menu of the group "Erstellen" (no button of its own: the group keeps its few most used tools as buttons).
  toolbar: { group: "create", rank: spec.rank, button: false, repeatable: true, label: (t) => t("steps.box.toolLabel"), tip: (t) => t("steps.box.toolTip") },
  defineCommands: definePrimitiveCommands("box"),
});
