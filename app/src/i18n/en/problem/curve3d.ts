// English problem texts of the 3D curve step (typed against de/problem/curve3d.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"curve3d"> = {
  curve3d_empty: "The chosen sources make no curve. Choose other sources.",
  curve3d_empty_surfaces_miss: "The two chosen surfaces do not cut each other, so there is no intersection curve. Choose faces or bodies that pass through each other.",
  curve3d_empty_projection_misses: "Projected in the chosen direction, the curves hit none of the chosen faces. Choose other faces or the other direction.",
};

export default texts;
