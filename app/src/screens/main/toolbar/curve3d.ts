// The tool of the 3D curve in the group "Konstruktion": an entry of the group's menu after the
// planes, axes and points, before the coordinate system. It is not a button of the row: the row is full at the narrowest window width (960 px),
// and in German a second button in this group (about 60 px) pushes the last group ("Netz importieren") past the window's edge. The offset plane
// stays the group's one button (as planned for the group). It is left out until a new 3D curve may be made (steps/curve3d/ready.ts).
import { CURVE3D_GLYPH } from "../../../steps/curve3d/glyph.ts";
import { CURVE3D_READY } from "../../../steps/curve3d/ready.ts";
import { defineToolbarTools, type ToolbarTool } from "../toolbar-types.ts";

const tool: ToolbarTool = {
  id: "curve3d",
  group: "construct",
  rank: 68,
  button: false,
  repeatable: true,
  glyph: CURVE3D_GLYPH,
  label: (t) => t("steps.curve3d.title"),
  tip: (t) => t("steps.curve3d.toolTip"),
  state: (context) => {
    const command = context.commands.list.find((c) => c.type === "curve3d");
    if (!command) return { unavailable: context.t("main.toolbar.notYet") };
    const running = context.commands.active;
    // Another function holds the model preview: this one waits (its own tool ends it again).
    if (running && running !== command) return { unavailable: context.t("main.toolbar.commandRunning") };
    return { unavailable: command.unavailable ?? undefined, active: command.active, run: () => command.start() };
  },
};

export default defineToolbarTools(CURVE3D_READY ? [tool] : []);
