// The step kind "sphere": a solid standing on a plane or flat face the user chose, made in one dialog without a sketch. What the kind makes, works on
// and needs is answered by its rules (document/kinds/sphere.ts); the descriptor adds the icon, the toolbar entry and the commands.
import type { SphereFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { definePrimitiveCommands } from "../primitive-common/commands.ts";
import { PRIMITIVES } from "../primitive-common/spec.ts";

const spec = PRIMITIVES.sphere;

export default defineStepFromRules<SphereFeature>("sphere", spec.glyph, {
  // In the menu of the group "Erstellen" (no button of its own: the group keeps its few most used tools as buttons).
  toolbar: { group: "create", rank: spec.rank, button: false, repeatable: true, label: (t) => t("steps.sphere.toolLabel"), tip: (t) => t("steps.sphere.toolTip") },
  defineCommands: definePrimitiveCommands("sphere"),
});
