// English titles of the commands of connections between parts (typed against de/commands/joint.ts).
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"joint"> = {
  joint: {
    create: "Connect two parts",
    rename: "Rename a connection",
    delete: "Delete a connection",
    move: "Move a connection",
    toRest: "Put a connection to rest",
    setLimits: "Set the limits of a connection",
    setSuppressed: "Suppress or switch on a connection",
    setVisible: "Show or hide the sign of a connection",
    link: "Link connections",
  },
};

export default texts;
