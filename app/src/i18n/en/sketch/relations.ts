// English texts of the tools that copy: mirror, rectangular pattern, circular pattern (typed against de/sketch/relations.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"relations"> = {
  tools: {
    mirror: "Mirror",
    patternRect: "Rectangular pattern",
    patternCirc: "Circular pattern",
  },
  prompt: {
    mirrorChoose: "Mirror: choose what to mirror, then click into empty space.",
    mirrorLine: "Mirror: choose the line to mirror at.",
    patternRectChoose: "Rectangular pattern: choose what to copy, then click into empty space.",
    patternRectValues: "Point the direction with the mouse, type count and spacing; click or Enter makes the pattern.",
    patternCircChoose: "Circular pattern: choose what to copy, then click into empty space.",
    patternCircCentre: "Place the centre the copies are turned about.",
    patternCircValues: "Type count and angle; click or Enter makes the pattern.",
  },
  typed: {
    count: "Count",
    spacing: "Spacing",
    count2: "Count 2",
    spacing2: "Spacing 2",
  },
  reject: {
    mirrorTitle: "Cannot mirror",
    mirrorLead: "The mirroring was not applied, the sketch stays unchanged.",
    patternRectTitle: "Pattern not applied",
    patternRectLead: "The rectangular pattern was not applied, the sketch stays unchanged.",
    patternCircTitle: "Pattern not applied",
    patternCircLead: "The circular pattern was not applied, the sketch stays unchanged.",
  },
};

export default texts;
