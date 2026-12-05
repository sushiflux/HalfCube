// English problem texts of the step kind shell (typed against de/problem/shell.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"shell"> = {
  shell_failed:
    "The body cannot be hollowed out with this wall thickness and these open faces: walls would meet each other or another part of the body, an opening cannot be cut that way, or the body is hollow already or made of several parts. Choose a thinner wall or other open faces.",
  shell_too_thick:
    "A face curves with a radius of {radius}, more tightly than the wall on its side is thick (wall thickness {thickness}); its inner side cannot follow it. Choose a thinner wall or another side.",
  shell_splits: "The hollowed body would fall apart into several parts because an opening runs all the way around. Choose other open faces.",
};

export default texts;
