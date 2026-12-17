// English titles of the commands of the components (typed against de/commands/component.ts).
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"component"> = {
  component: {
    activate: "Activate a component",
    create: "New component",
    delete: "Delete a component",
    dissolve: "Dissolve a component",
    fromGroup: "Turn a group into a component",
    moveBodies: "Move bodies into a component",
    rename: "Rename a component",
    setColor: "Change the colour of a component",
    setParent: "Put a component into another one",
    setVisible: "Show or hide a component",
  },
};

export default texts;
