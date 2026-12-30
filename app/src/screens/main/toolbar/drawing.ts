// The tools of the drawing tab: the paper, the scale and the views of the sheet, sections and details, its dimensions, the parts list and the signs on it. The window says what they do
// (drawing/use-drawing-workspace.ts and drawing/edit/use-drawing-edit.ts); outside the drawing workspace the tab is not shown.
import { defineToolbarTools, type ToolbarTool } from "../toolbar-types.ts";
import type { DrawingToolWiring } from "../drawing/tool-wiring.ts";
import type { DrawingMenu } from "../drawing/use-drawing-workspace.ts";
import type { GlyphName } from "../../../ui/glyph-data.ts";

type Words = "paper" | "scale" | "auto" | "views";

const menuTool = (id: string, group: "sheet" | "measures", rank: number, glyph: GlyphName, words: Words, menu: DrawingMenu): ToolbarTool => ({
  id,
  tab: "drawing",
  group,
  rank,
  button: true,
  repeatable: false,
  variant: "menu",
  glyph,
  label: (t) => (words === "views" ? t("main.drawingEdit.tool.views.label") : t(`main.drawingWorkspace.${words}.label`)),
  tip: (t) => (words === "views" ? t("main.drawingEdit.tool.views.tip") : t(`main.drawingWorkspace.${words}.tip`)),
  state: ({ drawingTools: tools, t }) => {
    if (!tools) return { unavailable: t("main.toolbar.notYet") };
    if (!tools.ready) return { unavailable: t("main.drawingWorkspace.noSheet") };
    const label = menu === "paper" ? tools.paper : menu === "scale" ? tools.scale : undefined;
    const upright = menu === "paper" && tools.upright === true;
    return { open: tools.menu === menu, label, ...(upright ? { glyph: "sheetPaperUpright" as const } : {}), run: () => tools.toggle(menu) };
  },
});

/** A tool that acts on the sheet at once; `active` says whether it is on, absent for one that has no on and off. */
const sheetTool = (
  id: string,
  group: "sheet" | "measures" | "list" | "marks",
  rank: number,
  glyph: GlyphName,
  words: "section" | "detail" | "dimension" | "sight" | "grain" | "note" | "parts",
  active: ((tools: DrawingToolWiring) => boolean) | null,
  run: (tools: DrawingToolWiring) => void,
): ToolbarTool => ({
  id,
  tab: "drawing",
  group,
  rank,
  button: true,
  repeatable: false,
  glyph,
  label: (t) => t(`main.drawingEdit.tool.${words}.label`),
  tip: (t) => t(`main.drawingEdit.tool.${words}.tip`),
  state: ({ drawingTools: tools, t }) => {
    if (!tools) return { unavailable: t("main.toolbar.notYet") };
    if (!tools.ready) return { unavailable: t("main.drawingWorkspace.noSheet") };
    return { ...(active ? { active: active(tools) } : {}), run: () => run(tools) };
  },
});

/** Lines, shapes, centre lines, chains of dimensions and pictures drawn by hand. */
const byHandTool: ToolbarTool = {
  id: "drawingByHand",
  tab: "drawing",
  group: "marks",
  rank: 40,
  button: true,
  repeatable: false,
  variant: "menu",
  glyph: "toolLine",
  label: (t) => t("main.drawingSheetSetup.hand.button"),
  tip: (t) => t("main.drawingSheetSetup.hand.tip"),
  state: ({ drawingTools: tools, t }) => {
    if (!tools) return { unavailable: t("main.toolbar.notYet") };
    if (!tools.handReady) return { unavailable: t("main.drawingWorkspace.noSheet") };
    return { open: tools.handMenu, active: tools.hand, run: () => tools.toggleHand() };
  },
};

export default defineToolbarTools([
  menuTool("drawingPaper", "sheet", 10, "sheetPaper", "paper", "paper"),
  menuTool("drawingScale", "sheet", 20, "sheetScale", "scale", "scale"),
  menuTool("drawingViews", "sheet", 30, "sheetViews", "views", "views"),
  sheetTool("drawingSection", "sheet", 40, "viewSection", "section", (tools) => tools.active === "section", (tools) => tools.toggleTool("section")),
  sheetTool("drawingDetail", "sheet", 50, "viewDetail", "detail", (tools) => tools.active === "detail", (tools) => tools.toggleTool("detail")),
  sheetTool("drawingDimension", "measures", 5, "toolDim", "dimension", (tools) => tools.active === "dim", (tools) => tools.toggleTool("dim")),
  menuTool("drawingAuto", "measures", 10, "autoDimensions", "auto", "way"),
  sheetTool("drawingPartsList", "list", 10, "fnBom", "parts", (tools) => tools.hasList, (tools) => tools.partsList()),
  sheetTool("drawingSight", "marks", 10, "sightEdge", "sight", (tools) => tools.active === "sight", (tools) => tools.toggleTool("sight")),
  sheetTool("drawingGrain", "marks", 20, "grainDirection", "grain", (tools) => tools.grain, (tools) => tools.toggleGrain()),
  sheetTool("drawingNote", "marks", 30, "sheetNote", "note", null, (tools) => tools.addNote()),
  byHandTool,
]);
