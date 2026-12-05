// English texts of the tools that cut a curve (typed against de/sketch/modify-cut.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"modify-cut"> = {
  tools: {
    trim: "Trim",
    extend: "Extend",
    break: "Break",
  },
  prompt: {
    trimPick: "Trim: click the piece of a curve that should go. It ends where another curve cuts it.",
    trimNothing: "No other curve cuts this one, so there is nothing to trim. Choose a piece that borders another curve.",
    extendPick: "Extend: click the end of a line or an arc. It is lengthened up to the next curve.",
    extendNothing: "Extended, this end meets no other curve, or the curve has no end to go on. Choose another end.",
    breakPick: "Break: click a curve. It is divided into pieces of its own where other curves cut it.",
    breakNothing: "No other curve cuts this one, so there is nothing to break. Choose a piece that borders another curve.",
    cutRefusedProjected: "The projected geometry of the face is fixed and cannot be changed.",
    cutRefusedText: "A text cannot be changed with this tool.",
    cutRefusedCopy: "Copies of a pattern cannot be changed. Change the source, the copies follow.",
    cutRefusedConic: "The fullness of this conic is a formula and would change. Replace the formula with a fixed value.",
    cutRefusedLimit: "Too many curves meet in this sketch for the tool to work them out. Remove curves or split the sketch into several sketches.",
    cutRefusedFailed: "The places where the curves cut each other cannot be worked out. Try another curve or a simpler sketch.",
  },
  reject: {
    trimTitle: "Trim not possible",
    trimLead: "The curve was not trimmed, the sketch stays as it was.",
    extendTitle: "Extend not possible",
    extendLead: "The curve was not extended, the sketch stays as it was.",
    breakTitle: "Break not possible",
    breakLead: "The curve was not broken, the sketch stays as it was.",
  },
};

export default texts;
