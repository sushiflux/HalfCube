// English titles of the commands of the selection sets and of isolating (typed against de/commands/selection-sets.ts).
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"selection-sets"> = {
  selectionSet: {
    create: "Make a selection set",
    rename: "Rename a selection set",
    replace: "Replace the content of a selection set",
    delete: "Delete a selection set",
    select: "Select a selection set",
  },
  view: {
    isolate: "Isolate a body, sketch, component or selection set",
    endIsolation: "End the isolation",
  },
};

export default texts;
