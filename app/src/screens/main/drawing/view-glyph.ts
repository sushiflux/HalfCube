// The symbol of each kind of view of a sheet.
import type { DrawingView } from "../../../document/types.ts";
import type { GlyphName } from "../../../ui/glyph-data.ts";

const GLYPHS: Record<DrawingView["kind"], GlyphName> = {
  top: "viewFromTop",
  front: "viewFromFront",
  left: "viewFromLeft",
  right: "viewFromRight",
  back: "viewFromBack",
  bottom: "viewFromBottom",
  pictorial: "viewPictorial",
  section: "viewSection",
  detail: "viewDetail",
  auxiliary: "viewAuxiliary",
};

export const viewGlyph = (kind: DrawingView["kind"]): GlyphName => GLYPHS[kind];
