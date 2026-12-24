// The tool "Neue Komponente": the first tool of the group "Baugruppe", first in the row of the body tab. It opens the small window that asks for the name and
// the component the new one belongs to.
import { requestNewComponentWindow } from "../component-events.ts";
import { openDialogTool } from "../toolbar-dialog.ts";
import { defineToolbarTools } from "../toolbar-types.ts";

export default defineToolbarTools({
  id: "newComponent",
  group: "assembly",
  rank: 10,
  button: true,
  // It only opens a window; a stray Space must not open it again.
  repeatable: false,
  glyph: "newComponent",
  label: (t) => t("steps.component.newLabel"),
  tip: (t) => t("steps.component.newTip"),
  state: (context) => ({
    unavailable: context.commands.active ? context.t("main.toolbar.commandRunning") : undefined,
    run: () => openDialogTool(context, requestNewComponentWindow),
  }),
});
