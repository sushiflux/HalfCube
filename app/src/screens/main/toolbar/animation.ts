// The tools of the animation tab: the templates (ready-made movements) and the single movements for a view, a text and fading. The window says what they do
// (animation/use-animation-tools.ts); outside the animation workspace the tab is not shown.
import { defineToolbarTools, type ToolbarTool } from "../toolbar-types.ts";
import type { AnimationToolWiring } from "../animation/tool-wiring.ts";
import type { GlyphName } from "../../../ui/glyph-data.ts";
import type { MessageKey } from "../../../i18n/types.ts";

const tool = (id: string, group: "templates" | "add", rank: number, glyph: GlyphName, words: string, run: (tools: AnimationToolWiring, anchor: DOMRect) => void): ToolbarTool => ({
  id,
  tab: "animation",
  group,
  rank,
  button: true,
  // Space does nothing in the animation workspace, and a second template would put the same movements in again.
  repeatable: false,
  glyph,
  label: (t) => t(`main.animationTools.${words}.label` as MessageKey),
  tip: (t) => t(`main.animationTools.${words}.tip` as MessageKey),
  state: (context) => {
    const tools = context.animationTools;
    return tools ? { run: (anchor) => run(tools, anchor) } : { unavailable: context.t("main.toolbar.notYet") };
  },
});

export default defineToolbarTools([
  tool("animOpenClose", "templates", 10, "jointRevolute", "openClose", (tools) => tools.openClose()),
  tool("animExplode", "templates", 20, "fnExplode", "explode", (tools) => tools.explode()),
  tool("animAssemble", "templates", 30, "animAssemble", "assemble", (tools) => tools.assemble()),
  tool("animTurntable", "templates", 40, "animTurntable", "turntable", (tools) => tools.turntable()),
  {
    ...tool("animView", "add", 10, "camera", "view", (tools, anchor) => tools.openViews(anchor)),
    variant: "menu",
    state: (context) => {
      const tools = context.animationTools;
      return tools ? { open: tools.viewsOpen, run: (anchor) => tools.openViews(anchor) } : { unavailable: context.t("main.toolbar.notYet") };
    },
  },
  tool("animText", "add", 20, "animText", "text", (tools) => tools.text()),
  tool("animFade", "add", 30, "animFade", "fade", (tools) => tools.fade()),
]);
