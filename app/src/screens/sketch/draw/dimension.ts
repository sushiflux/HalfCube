// The dimension tool ("Maß"): what the user clicks is what is measured. The tool itself is in ../dimension-tool.ts; this module
// puts it into the toolbar and gives it its key.
import { DimensionTool } from "../dimension-tool.ts";
import type { DrawToolModule } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    dimension: true;
  }
  interface DrawPromptIds {
    dimensionFirst: true;
    dimensionSecond: true;
    dimensionLine: true;
    dimensionCircle: true;
    dimensionArc: true;
    dimensionEllipse: true;
    dimensionPlace: true;
  }
}

const dimension: DrawToolModule<"dimension"> = {
  id: "dimension",
  key: "D",
  glyph: "toolDim",
  // It measures; it draws no geometry, so it has no square pointer and no snap points of curves.
  draws: false,
  order: 100,
  repeatable: true,
  toolbar: { group: "dimension", button: true },
  create: (ctx) => new DimensionTool(ctx),
};

export default dimension;
