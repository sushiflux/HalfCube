// English problem texts of the step kind replaceFace (typed against de/problem/replaceFace.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"replaceFace"> = {
  replace_face_misses:
    "The target face does not lie everywhere in front of or behind the chosen faces, seen along their normals, or it runs along that direction. The body would stay open there. Choose a target face that covers the faces completely.",
  replace_face_unsupported: "Only planar faces can be replaced. Choose planar faces.",
};

export default texts;
