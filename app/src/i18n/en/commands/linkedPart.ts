// English titles of the commands of parts that come from a file (typed against de/commands/linkedPart.ts).
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"linkedPart"> = {
  linkedPart: {
    insert: "Insert a part from a file",
    takeOver: "Get the new state",
    look: "Look for new states",
    openFile: "Open the file of the part",
    detach: "Detach a part from the file",
  },
};

export default texts;
