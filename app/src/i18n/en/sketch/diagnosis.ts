// English texts of the findings of the solver (typed against de/sketch/diagnosis.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"diagnosis"> = {
  status: {
    partialHint: "Partly determined already: {list}. The sketch is still solved.",
    explainedLead: "Already determined by:",
    explainedTail: "The sketch is still solved.",
  },
  reject: {
    unnamed: "The sketch cannot be solved. The engine did not say which constraints or dimensions are involved.",
  },
};

export default texts;
