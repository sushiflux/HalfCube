// The titles of the commands of the construction planes, axes and points (S-key search, menus); typed against the German file of the same name.
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"construction"> = {
  constructionPlane: {
    create: "Create a construction plane",
    edit: "Edit a construction plane",
  },
  constructionAxis: {
    create: "Create a construction axis",
    edit: "Edit a construction axis",
  },
  constructionPoint: {
    create: "Create a construction point",
    edit: "Edit a construction point",
  },
};

export default texts;
