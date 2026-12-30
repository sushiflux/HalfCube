// The tools of the render tab: the camera of the picture (a saved view, the shape, the lens) and how the bodies look. The window says what they do
// (render/RenderDesk.tsx); outside the render workspace the tab is not shown. The button that makes the picture stands at the end of the row (render/RenderButton.tsx).
import { defineToolbarTools, type ToolbarTool } from "../toolbar-types.ts";
import type { RenderMenu } from "../render/tool-wiring.ts";
import type { GlyphName } from "../../../ui/glyph-data.ts";

const menuTool = (id: string, rank: number, glyph: GlyphName, words: "view" | "format" | "lens", menu: RenderMenu): ToolbarTool => ({
  id,
  tab: "render",
  group: "camera",
  rank,
  button: true,
  repeatable: false,
  variant: "menu",
  glyph,
  label: (t) => t(`main.render.${words}.label`),
  tip: (t) => t(`main.render.${words}.tip`),
  state: ({ renderTools: tools, t }) => {
    if (!tools) return { unavailable: t("main.toolbar.notYet") };
    if (menu === "views" && !tools.hasViews) return { unavailable: t("main.render.view.none") };
    if (menu === "format" && tools.filmChosen) return { unavailable: t("main.film.formatOff") };
    return { open: tools.menu === menu, run: () => tools.toggle(menu) };
  },
});

export default defineToolbarTools([
  menuTool("renderView", 10, "camera", "view", "views"),
  menuTool("renderFormat", 20, "renderFormat", "format", "format"),
  menuTool("renderLens", 30, "renderLens", "lens", "lens"),
  {
    id: "renderAppearance",
    tab: "render",
    group: "look",
    rank: 10,
    button: true,
    repeatable: false,
    glyph: "fnAppearance",
    label: (t) => t("main.render.appearance.label"),
    tip: (t) => t("main.render.appearance.tip"),
    state: ({ renderTools: tools, t }) => (tools ? { active: tools.appearanceOpen, run: () => tools.appearance() } : { unavailable: t("main.toolbar.notYet") }),
  },
]);
