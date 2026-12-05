// The two tools of the group "Ändern" that are no step kind of their own: "Löschen" takes the chosen bodies out of the document with the steps
// that made them (after a question that names what goes), "Alle berechnen" rebuilds every step without the engine's cache. Both are actions of the
// remove kind's command in the window's list (steps/remove/tools.ts): only a step UI module has the selection, the question dialog and the status
// line. Neither makes a command of its own that the repeat key could start again, so both say repeatable: false.
import { isRemoveStepUi } from "../../../steps/remove/tools.ts";
import { defineToolbarTools, type ToolbarContext, type ToolbarTool, type ToolState } from "../toolbar-types.ts";

type Action = "delete" | "recompute";

function stateOf(context: ToolbarContext, action: Action): ToolState {
  const command = context.commands.list.find((c) => c.type === "remove");
  if (!isRemoveStepUi(command)) return { unavailable: context.t("main.toolbar.notYet") };
  // A function with a dialog open holds the model preview: these wait for it (the dialog is confirmed or cancelled first).
  if (context.commands.active) return { unavailable: context.t("main.toolbar.commandRunning") };
  return action === "delete"
    ? { unavailable: command.deleteUnavailable ?? undefined, run: () => command.deleteSelected() }
    : { unavailable: command.recomputeUnavailable ?? undefined, run: () => command.recomputeAll() };
}

const tools: ToolbarTool[] = [
  {
    id: "delete",
    group: "modify",
    rank: 150,
    repeatable: false,
    glyph: "fnRemove",
    label: (t) => t("main.toolbar.delete"),
    tip: (t) => t("main.toolbar.deleteTip"),
    state: (context) => stateOf(context, "delete"),
  },
  {
    id: "recompute",
    group: "modify",
    rank: 160,
    repeatable: false,
    glyph: "fnRecompute",
    label: (t) => t("main.toolbar.recompute"),
    tip: (t) => t("main.toolbar.recomputeTip"),
    state: (context) => stateOf(context, "recompute"),
  },
];

export default defineToolbarTools(tools);
