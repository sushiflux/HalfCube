// The tool "Netz einfügen" of the group "Einfügen". It is left out until inserting a mesh file is offered (steps/meshImport/ready.ts); the group is not
// shown while it holds no tool.
import { MESH_IMPORT_READY } from "../../../steps/meshImport/ready.ts";
import { defineToolbarTools, type ToolbarTool } from "../toolbar-types.ts";

const tool: ToolbarTool = {
  id: "meshImport",
  group: "insert",
  rank: 10,
  button: true,
  repeatable: true,
  glyph: "fnInsertMesh",
  label: (t) => t("steps.meshImport.title"),
  tip: (t) => t("steps.meshImport.toolTip"),
  state: (context) => {
    const command = context.commands.list.find((c) => c.type === "meshImport");
    if (!command) return { unavailable: context.t("main.toolbar.notYet") };
    const running = context.commands.active;
    // Another function holds the model preview: this one waits (its own tool ends it again).
    if (running && running !== command) return { unavailable: context.t("main.toolbar.commandRunning") };
    return { unavailable: command.unavailable ?? undefined, active: command.active, run: () => command.start() };
  },
};

export default defineToolbarTools(MESH_IMPORT_READY ? [tool] : []);
