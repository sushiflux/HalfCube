// The titles of the appearance commands (S-key search, menus); typed against the German file of the same name.
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"appearance"> = {
  body: {
    setAppearance: "Set the appearance of bodies or faces",
    setSurface: "Set a surface with a pattern",
    setGlow: "Let a part glow",
  },
  appearance: {
    open: "Open the appearance dialog",
    delete: "Remove an appearance from the project",
  },
};

export default texts;
