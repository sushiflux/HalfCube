// English titles of the commands of trimming, extending and breaking and of the command that lists their cuts (typed against de/commands/modify-cut.ts).
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"modify-cut"> = {
  sketch: {
    trim: {
      modify: "Sketch: trim a curve",
    },
    extend: {
      modify: "Sketch: extend a curve",
    },
    break: {
      modify: "Sketch: break a curve",
    },
    curveCuts: "Sketch: cuts of a curve",
  },
};

export default texts;
