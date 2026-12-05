// English words for the state of a constraint symbol (typed against de/sketch/badge.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"badge"> = {
  badge: {
    withState: "{name}, {state}",
    state: {
      partiallyRedundant: "partly determined already",
      redundant: "determined already",
      conflicting: "contradicts other constraints or dimensions",
      lost: "reference lost",
    },
  },
};

export default texts;
