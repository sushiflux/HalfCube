// English problem texts of the step kind split (typed against de/problem/split.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"split"> = {
  split_misses: "The tool cuts nothing ({refs}). Choose a tool that crosses the body or the faces.",
  split_pieces_changed: "The split now gives a different number of bodies than before. Open the step for editing and confirm it with OK.",
  silhouette_none: "Seen from this direction the chosen faces have no silhouette line ({refs}). Choose another direction or other faces.",
};

export default texts;
