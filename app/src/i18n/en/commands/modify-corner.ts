// English titles of the commands of the corner modifications (typed against de/commands/modify-corner.ts).
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"modify-corner"> = {
  sketch: {
    fillet: { modify: "Sketch: fillet a corner" },
    chamfer: { modify: "Sketch: chamfer a corner" },
    blend: { modify: "Sketch: blend curve between two ends" },
  },
};

export default texts;
