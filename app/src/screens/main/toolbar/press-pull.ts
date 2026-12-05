// The tool "Drücken/Ziehen" of the group "Ändern": the first button of the group. It is no step kind of its own (the step it writes
// is an offset face step), so its entry stands here and starts the command of the window's list named "pressPull" (steps/press-pull/ui.tsx),
// handing it the extrusion's command for a sketch area. It starts a command of its own each time, so the repeat key (Space) may start it again.
import { isPressPullUi, PRESS_PULL } from "../../../steps/press-pull/tool.ts";
import { defineToolbarTools, type ToolbarContext, type ToolbarTool, type ToolState } from "../toolbar-types.ts";

function stateOf(context: ToolbarContext): ToolState {
  const command = context.commands.list.find((c) => c.type === PRESS_PULL);
  if (!isPressPullUi(command)) return { unavailable: context.t("main.toolbar.notYet") };
  const extrude = context.commands.list.find((c) => c.type === "extrude") ?? null;
  return { unavailable: command.unavailable ?? undefined, active: command.active, run: () => command.startWith(extrude) };
}

const tool: ToolbarTool = {
  id: PRESS_PULL,
  group: "modify",
  rank: 5,
  button: true,
  repeatable: true,
  glyph: "fnPushPull",
  label: (t) => t("main.toolbar.pressPull"),
  tip: (t) => t("main.toolbar.pressPullTip"),
  state: stateOf,
};

export default defineToolbarTools(tool);
