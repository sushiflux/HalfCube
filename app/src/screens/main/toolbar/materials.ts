// The tool "Materialien verwalten": opens the dialog that lists, creates and changes the appearances and physical materials of the document. It is no step, so it is a tool of the
// register: one entry in the "Ändern" group of the body tab, in the group's menu (no button of its own), after "Parameter ändern".
import { requestMaterialsDialog } from "../materials-model.ts";
import { openDialogTool } from "../toolbar-dialog.ts";
import { defineToolbarTools, type ToolbarContext, type ToolbarTool } from "../toolbar-types.ts";

const tool: ToolbarTool = {
  id: "materials",
  group: "modify",
  rank: 920,
  // The tool only opens a dialog; a stray Space must not open it again.
  repeatable: false,
  glyph: "fnMaterials",
  label: (t) => t("steps.materials.toolLabel"),
  tip: (t) => t("steps.materials.toolTip"),
  // The dialog changes the document, so it waits while a function (an extrusion) holds the preview.
  state: (context: ToolbarContext) => ({
    unavailable: context.commands.active ? context.t("main.toolbar.commandRunning") : undefined,
    run: () => openDialogTool(context, requestMaterialsDialog),
  }),
};

export default defineToolbarTools([tool]);
