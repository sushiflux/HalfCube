// English titles of the commands of moving, copying and scaling (typed against de/commands/modify-transform.ts).
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"modify-transform"> = {
  sketch: {
    move: {
      modify: "Sketch: move and turn the selection",
    },
    copy: {
      modify: "Sketch: copy the selection",
    },
    scale: {
      modify: "Sketch: scale the selection",
    },
  },
};

export default texts;
