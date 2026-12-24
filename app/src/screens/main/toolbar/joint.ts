// The tool "Verbinden", the second button of the group "Baugruppe": it puts two parts of the active component together at one point each (steps/joint/ui.tsx).
import { JOINT } from "../../../steps/joint/tool.ts";
import { defineToolbarTools } from "../toolbar-types.ts";

export default defineToolbarTools({
  id: JOINT,
  group: "assembly",
  rank: 20,
  button: true,
  repeatable: true,
  glyph: "fnJoint",
  label: (t) => t("steps.joint.toolLabel"),
  tip: (t) => t("steps.joint.toolTip"),
  state: (context) => {
    const command = context.commands.list.find((c) => c.type === JOINT);
    if (!command) return { unavailable: context.t("main.toolbar.notYet") };
    const running = context.commands.active;
    if (running && running !== command) return { unavailable: context.t("main.toolbar.commandRunning") };
    return { unavailable: command.unavailable ?? undefined, active: command.active, run: () => command.start() };
  },
});
