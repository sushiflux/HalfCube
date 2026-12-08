// The tool of the coordinate system in the menu of the group "Konstruktion", after the planes, axes and points. It is left out until a new
// coordinate system may be made (steps/coordinateSystem/ready.ts).
import { COORDINATE_SYSTEM_GLYPH } from "../../../steps/coordinateSystem/glyph.ts";
import { COORDINATE_SYSTEM_READY } from "../../../steps/coordinateSystem/ready.ts";
import { defineToolbarTools, type ToolbarTool } from "../toolbar-types.ts";

const tool: ToolbarTool = {
  id: "coordinateSystem",
  group: "construct",
  rank: 70,
  button: false,
  repeatable: true,
  glyph: COORDINATE_SYSTEM_GLYPH,
  label: (t) => t("steps.coordinateSystem.title"),
  tip: (t) => t("steps.coordinateSystem.toolTip"),
  state: (context) => {
    const command = context.commands.list.find((c) => c.type === "coordinateSystem");
    if (!command) return { unavailable: context.t("main.toolbar.notYet") };
    const running = context.commands.active;
    // Another function holds the model preview: this one waits (its own tool ends it again).
    if (running && running !== command) return { unavailable: context.t("main.toolbar.commandRunning") };
    return { unavailable: command.unavailable ?? undefined, active: command.active, run: () => command.start() };
  },
};

export default defineToolbarTools(COORDINATE_SYSTEM_READY ? [tool] : []);
