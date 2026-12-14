// The titles of the commands of "3D print" (S-key search, menus); typed against the German file of the same name.
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"print"> = {
  print: {
    open: "3D print: choose bodies and quality",
    run: "3D print (without a dialog)",
  },
};

export default texts;
