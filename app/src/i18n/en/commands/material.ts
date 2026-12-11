// The titles of the material commands (S-key search, menus); typed against the German file of the same name.
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"material"> = {
  body: {
    setMaterial: "Set the material of a body",
  },
  document: {
    setMassUnit: "Change the mass unit",
  },
  material: {
    open: "Open the physical material dialog",
  },
};

export default texts;
