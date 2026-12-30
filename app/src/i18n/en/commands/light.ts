// The titles of the commands of the lamps and light groups (S-key search, menus); typed against the German file of the same name.
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"light"> = {
  lamp: {
    create: "Add a lamp",
    set: "Adjust a lamp",
    rename: "Rename a lamp",
    delete: "Delete a lamp",
    setTarget: "Aim a lamp",
    setSeat: "Move a lamp",
  },
  light: {
    set: "Adjust a light",
  },
  lightGroup: {
    create: "Make a light group",
    rename: "Rename a light group",
    delete: "Break up a light group",
    add: "Add to a light group",
    remove: "Take out of the light group",
    set: "Adjust a light group",
    setColor: "Give everything in the light group this colour",
    setGradient: "Set the colour gradient of the light group",
  },
};

export default texts;
