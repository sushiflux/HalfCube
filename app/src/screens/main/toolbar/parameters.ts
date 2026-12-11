// The tool "Parameter ändern": opens the parameter dialog. It is no step and no sketch tool, so it is a tool of the register: one entry in the
// "Ändern" group of the body tab and one in the "Ändern" group of the sketch tab (the sketch tab draws its own tools and adds the register's
// entries of its tab, sketch/SketchToolbar.tsx). Both are entries of the group's menu (no button of their own) at the end of the group.
import { requestParametersDialog } from "../../../commands/builtin-parameters.ts";
import { openDialogTool } from "../toolbar-dialog.ts";
import { defineToolbarTools, type ToolbarContext, type ToolbarTool } from "../toolbar-types.ts";

const base = {
  group: "modify",
  rank: 900,
  // The tool only opens a dialog; a stray Space must not open it again.
  repeatable: false,
  glyph: "fnParameters",
  label: (t) => t("main.toolbar.parameters"),
  tip: (t) => t("main.toolbar.parametersTip"),
  // The dialog changes the document, so it waits while a function (an extrusion) holds the preview.
  state: (context: ToolbarContext) => ({
    unavailable: context.commands.active ? context.t("main.toolbar.commandRunning") : undefined,
    run: () => openDialogTool(context, requestParametersDialog),
  }),
} as const satisfies Omit<ToolbarTool, "id">;

export default defineToolbarTools([
  { ...base, id: "parameters" },
  { ...base, id: "sketch-parameters", tab: "sketch" },
]);
