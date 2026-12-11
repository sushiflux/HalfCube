// The tool "Physisches Material": opens the material dialog. It is no step and no sketch tool, so it is a tool of the register: one entry in the "Ändern" group
// of the body tab, an entry of the group's menu (no button of its own). The dialog changes the document without a step of the timeline.
import { requestMaterialDialog } from "../../../commands/builtin-material.ts";
import { openDialogTool } from "../toolbar-dialog.ts";
import { defineToolbarTools, type ToolbarContext, type ToolbarTool } from "../toolbar-types.ts";

export default defineToolbarTools([
  {
    id: "material",
    group: "modify",
    rank: 910,
    // Repeating it (Space) opens the dialog for the selection again: a fresh dialog, nothing carried over.
    repeatable: true,
    glyph: "fnMaterial",
    label: (t) => t("steps.material.title"),
    tip: (t) => t("steps.material.toolTip"),
    // The dialog changes the document, so it waits while a function holds the preview.
    state: (context: ToolbarContext) => ({
      unavailable: context.commands.active ? context.t("main.toolbar.commandRunning") : undefined,
      run: () => openDialogTool(context, requestMaterialDialog),
    }),
  },
] as const satisfies readonly ToolbarTool[]);
