// English titles of the commands of the split steps (typed against de/commands/split.ts).
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"split"> = {
  splitBody: { create: "Split body", edit: "Edit a body split" },
  splitFace: { create: "Split face", edit: "Edit a face split" },
  splitSilhouette: { create: "Split silhouette", edit: "Edit a silhouette split" },
};

export default texts;
