// The tool "Messen", the first button of the group "Prüfen". It is left out until measuring is offered (steps/measure/ready.ts).
import { MEASURE_READY } from "../../../steps/measure/ready.ts";
import { MEASURE } from "../../../steps/measure/tool.ts";
import { defineToolbarTools, type ToolbarTool } from "../toolbar-types.ts";

const tool: ToolbarTool = {
  id: MEASURE,
  group: "inspect",
  rank: 10,
  button: true,
  repeatable: true,
  glyph: "fnMeasure",
  label: (t) => t("steps.measure.title"),
  tip: (t) => t("steps.measure.toolTip"),
  state: (context) => {
    const command = context.commands.list.find((c) => c.type === MEASURE);
    if (!command) return { unavailable: context.t("main.toolbar.notYet") };
    const running = context.commands.active;
    // Another function holds the model preview: this one waits (its own tool ends it again).
    if (running && running !== command) return { unavailable: context.t("main.toolbar.commandRunning") };
    return { unavailable: command.unavailable ?? undefined, active: command.active, run: () => command.start() };
  },
};

export default defineToolbarTools(MEASURE_READY ? [tool] : []);
