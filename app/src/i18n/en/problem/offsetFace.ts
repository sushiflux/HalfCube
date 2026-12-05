// English problem texts of the step kind offsetFace (typed against de/problem/offsetFace.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"offsetFace"> = {
  offset_face_failed: "The faces cannot be moved by {distance}. Choose another distance.",
  offset_face_through: "At this distance a face would reach another part of the body or pass through it. At most {allowed} is possible.",
  offset_face_tangent: "A chosen face runs smoothly into a neighbouring face that does not move with it, such as a fillet. Choose that face too or change the fillet itself.",
};

export default texts;
