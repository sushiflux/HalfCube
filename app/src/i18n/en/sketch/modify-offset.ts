// English texts of the offset tool (typed against de/sketch/modify-offset.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"modify-offset"> = {
  tools: {
    offset: "Offset",
  },
  prompt: {
    offsetPick: "Offset: click a curve. “Whole chain” offsets everything joined to it, Shift turns that around.",
    offsetDistance: "Move the pointer to the side of the offset, type the distance (starts at 10 mm), confirm with Enter or a click.",
    offsetApprox:
      "The chain holds an ellipse, a spline or a conic: the offset becomes a fixed approximation that is not linked to its source. A spline with a corner, or a very long spline, cannot be offset.",
  },
  offset: {
    chain: "Whole chain",
  },
  typed: {
    offsetDistance: "Distance",
  },
  reject: {
    offsetTitle: "Offset not made",
    offsetLead: "The offset was not made, the sketch stays as it was.",
  },
};

export default texts;
