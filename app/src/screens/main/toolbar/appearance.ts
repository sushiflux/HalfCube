// The tool "Erscheinungsbild": opens the dialog that sets the colour, metalness and roughness of the selected bodies, components or faces. It is no step and no sketch
// tool, so it is a tool of the register: one entry in the "Ändern" group of the body tab, an entry of the group's menu (no button of its own), after "Physisches Material".
import { requestAppearanceDialog } from "../../../commands/builtin-appearance.ts";
import { openDialogTool } from "../toolbar-dialog.ts";
import { defineToolbarTools, type ToolbarContext, type ToolbarTool } from "../toolbar-types.ts";

export default defineToolbarTools([
  {
    id: "appearance",
    group: "modify",
    rank: 915,
    // Repeating it (Space) opens the dialog for the selection again: a fresh dialog, nothing carried over.
    repeatable: true,
    glyph: "fnAppearance",
    label: (t) => t("steps.appearance.title"),
    tip: (t) => t("steps.appearance.toolTip"),
    // The dialog changes the document, so it waits while a function holds the preview.
    state: (context: ToolbarContext) => ({
      unavailable: context.commands.active ? context.t("main.toolbar.commandRunning") : undefined,
      run: () => openDialogTool(context, requestAppearanceDialog),
    }),
  },
] as const satisfies readonly ToolbarTool[]);
