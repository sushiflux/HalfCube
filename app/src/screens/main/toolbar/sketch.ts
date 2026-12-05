// The tool "Skizze": starts the choice of a plane for a new sketch. It is no step command (the sketch is opened by the window), so it is a tool
// of its own and not the slot of the step kind "sketch".
import { defineToolbarTools } from "../toolbar-types.ts";

export default defineToolbarTools({
  id: "sketch",
  group: "create",
  rank: 10,
  button: true,
  repeatable: true,
  glyph: "sketch",
  label: (t) => t("main.toolbar.sketch"),
  tip: (t) => t("main.toolbar.pickPlane"),
  state: (context) => ({
    unavailable: !context.engineReady ? context.t("main.toolbar.engineNotReady") : context.commands.active ? context.t("main.toolbar.commandRunning") : undefined,
    active: context.pickingPlane,
    run: () => context.onNewSketch(),
  }),
});
