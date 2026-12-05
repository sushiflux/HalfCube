// English titles of the commands of the primitive steps (typed against de/commands/primitives.ts).
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"primitives"> = {
  box: { create: "Create a box", edit: "Edit a box" },
  cylinder: { create: "Create a cylinder", edit: "Edit a cylinder" },
  sphere: { create: "Create a sphere", edit: "Edit a sphere" },
  torus: { create: "Create a torus", edit: "Edit a torus" },
};

export default texts;
