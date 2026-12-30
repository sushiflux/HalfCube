// The tools of the menu "Draw" that the command search finds by their own names: a sketch, what is counted from a corner, the circle through holes and the sign at a changed
// place. Choosing one there is the click on its row of the menu.
import type { Translate } from "../../../i18n/core.ts";
import type { GlyphName } from "../../../ui/Glyph.tsx";
import type { ByHand } from "./by-hand/use-by-hand.ts";

const TOOLS = [
  ["sketch", "pencil"],
  ["ordinate", "ordinateDimension"],
  ["pitch", "pitchCircle"],
  ["mark", "revisionMark"],
] as const satisfies readonly (readonly [string, GlyphName])[];

export function handSearchTools(t: Translate, byHand: Pick<ByHand, "tool" | "toggleTool">): { id: string; glyph: GlyphName; name: string; run: () => void }[] {
  return TOOLS.map(([tool, glyph]) => ({
    id: `drawingHand-${tool}`,
    glyph,
    name: tool === "sketch" ? t("main.drawingSheetSketch.menu") : t(`main.drawingSheetSetup.hand.${tool}`),
    // A tool that is on already stays on.
    run: () => {
      if (byHand.tool !== tool) byHand.toggleTool(tool);
    },
  }));
}
