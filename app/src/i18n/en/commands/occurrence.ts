// English titles of the commands of parts that are put in several times (typed against de/commands/occurrence.ts).
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"occurrence"> = {
  occurrence: {
    insert: "Insert the same part again",
    copy: "Independent copy of a part",
    makeIndependent: "Make a part independent",
    move: "Move a part",
    place: "Move and turn parts",
    setFixed: "Hold or release a part",
    setVisible: "Show or hide an inserted part",
    rename: "Rename an inserted part",
    delete: "Delete an inserted part",
    putBack: "Connect a part to its surroundings",
    together: "Make parts built together move as one",
  },
};

export default texts;
