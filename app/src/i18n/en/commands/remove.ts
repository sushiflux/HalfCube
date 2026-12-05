// English titles of the commands of the remove step (typed against de/commands/remove.ts).
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"remove"> = {
  remove: { create: "Remove", edit: "Edit a removal" },
  body: { delete: "Delete bodies" },
  model: { recomputeAll: "Recompute all" },
};

export default texts;
