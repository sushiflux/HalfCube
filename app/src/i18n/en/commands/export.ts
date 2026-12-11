// The titles of the commands of the export (S-key search, menus); typed against the German file of the same name.
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"export"> = {
  export: {
    open: "Open the export dialog",
    run: "Export (without a dialog)",
  },
};

export default texts;
