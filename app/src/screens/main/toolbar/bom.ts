// The tool "Stückliste": opens the bill of materials. It is no step and changes nothing in the document, so it is a tool of the register: an entry in the
// "Ändern" group of the body tab, in the group's menu (no button of its own), after the parameter tool.
import { requestBomDialog } from "../../../materials/dialog-events.ts";
import { openDialogTool } from "../toolbar-dialog.ts";
import { defineToolbarTools, type ToolbarContext, type ToolbarTool } from "../toolbar-types.ts";

const tool = {
  id: "bom",
  group: "modify",
  rank: 940,
  // The tool only opens a dialog; a stray Space must not open it again.
  repeatable: false,
  glyph: "fnBom",
  label: (t) => t("steps.bom.title"),
  tip: (t) => t("steps.bom.toolTip"),
  // The list reads the model that a function holds in preview, so it waits until that function is confirmed or cancelled.
  state: (context: ToolbarContext) => ({
    unavailable: context.commands.active ? context.t("main.toolbar.commandRunning") : undefined,
    run: () => openDialogTool(context, requestBomDialog),
  }),
} as const satisfies ToolbarTool;

export default defineToolbarTools([tool]);
