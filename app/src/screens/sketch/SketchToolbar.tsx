// The tools of the sketch tab (palette variant): the drawing tools, the dimension tool and the constraint tools, which all come from the sketch
// tool registry (draw-registry.ts: their order, icon and group; their keys come from the key map, keys/). They are drawn with the group component
// of the toolbar, so a group with more tools than fit shows its most used ones and holds the others in the menu under its name; a group
// without a tool is not shown. Only tools live here; the status and the display switches are in the floating palette. A tool stays on
// until Esc or a second click on its button.
import { useT } from "../../i18n/runtime.ts";
import { lockedReason } from "../../platform-limits.ts";
import { ToolGroups } from "../main/Toolbar.tsx";
import { layoutGroups, toolViews } from "../main/toolbar-registry.ts";
import type { ToolbarWiring, ToolView } from "../main/toolbar-types.ts";
import { drawTools } from "./draw-registry.ts";
import { useKeymap } from "../../keys/keymap-runtime.ts";
import { sketchToolKeyLabel } from "./tools.ts";
import type { ToolId } from "./tool.ts";
import type { SketchSession } from "./session.ts";
import { useSessionState } from "./use-session.ts";

/** `offers`: the tools the open sketch has; absent: all. The others are not shown. */
export function SketchToolbar({ session, wiring, offers }: { session: SketchSession | null; wiring?: ToolbarWiring | undefined; offers?: ((id: ToolId) => boolean) | undefined }) {
  const t = useT();
  const state = useSessionState(session);
  // The tooltips show the keys of the key map; a change on the settings page shows at once.
  useKeymap();
  const off = session === null;
  const tip = (id: ToolId, name: string) => {
    const key = sketchToolKeyLabel(id);
    return key ? t("sketch.tools.tip", { name, key }) : name;
  };
  const stateOf = (id: ToolId): ToolView["state"] => {
    const unavailable = lockedReason("sketchTool", id) ?? (off ? t("main.toolbar.engineNotReady") : undefined);
    return { active: state.tool === id, run: () => session?.toggleTool(id), ...(unavailable !== undefined ? { unavailable } : {}) };
  };
  const views: ToolView[] = [
    // Every tool of the registry, in the order and with the icon, key and group its module gives. The constraints are small icon buttons of a grid.
    ...(offers ? drawTools.filter((module) => offers(module.id)) : drawTools).map(
      (module): ToolView => ({
        id: module.id,
        testId: `tool-${module.id}`,
        glyph: module.glyph,
        label: t(`sketch.tools.${module.id}`),
        tip: tip(module.id, t(`sketch.tools.${module.id}`)),
        ...(sketchToolKeyLabel(module.id) ? { key: sketchToolKeyLabel(module.id) } : {}),
        variant: "tool",
        compact: module.toolbar.group === "constraints",
        group: module.toolbar.group,
        rank: module.order,
        button: module.toolbar.button === true,
        ...(module.toolbar.family !== undefined ? { family: module.toolbar.family } : {}),
        repeatable: module.repeatable,
        state: stateOf(module.id),
      }),
    ),
    // The tools of the register that belong to this tab and are no sketch tools (the parameter dialog), as entries of their groups.
    ...(wiring ? toolViews("sketch", { ...wiring, t }) : []),
  ];
  return <ToolGroups groups={layoutGroups("sketch", views)} helpTab="sketch" />;
}
