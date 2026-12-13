// English titles of the projection commands of the sketch (typed against de/commands/sketch-project.ts).
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"sketch-project"> = {
  sketch: {
    project: "Project",
    intersect: "Intersect",
    projection: { unlink: "Break link", remove: "Remove projection" },
  },
};

export default texts;
