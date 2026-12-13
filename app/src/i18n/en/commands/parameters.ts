// The titles of the commands of the parameter dialog (S-key search, menus); typed against the German file of the same name.
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"parameters"> = {
  parameter: {
    comment: "Change the comment of a parameter",
    favorite: "Mark a parameter as a favourite",
    setModelValue: "Change the value of a step",
  },
  parameters: {
    open: "Open the parameters dialog",
    exportCsv: "Export the parameters as a CSV file",
    importCsv: "Import parameters from a CSV file",
    apply: "Set several values together",
  },
};

export default texts;
