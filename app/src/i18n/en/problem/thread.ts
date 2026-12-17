// English problem texts of the thread step (typed against de/problem/thread.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"thread"> = {
  thread_not_cylinder: "The face of the thread is not (any more) cylindrical. A thread lies on a cylindrical face. Choose the face again.",
  thread_not_cylinder_inner: "The face is now the wall of a hole, but the thread is stored as an external thread. Choose the face again.",
  thread_not_cylinder_outer: "The face is now the outside of a shaft, but the thread is stored as an internal thread. Choose the face again.",
  thread_not_cylinder_offset: "The offset of {offset} is as long as the face ({faceLength}) or longer, so nothing of the thread lies on it. Choose a smaller offset.",
  thread_size_mismatch:
    "The modelled thread does not fit its face: the face's diameter {faceDiameter} does not lie between the minor diameter {minorDiameter} and the major diameter {majorDiameter} of the size. Choose the matching size or a cosmetic thread.",
  thread_size_mismatch_pitch: "The pitch {pitch} is too large for the major diameter {majorDiameter}: the thread would have no core left. At most {allowed} are possible.",
  thread_too_long: "A modelled thread has at most 96 turns; this one would have {turns}. Make it shorter, take a larger pitch or choose a cosmetic thread.",
};

export default texts;
