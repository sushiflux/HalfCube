// English problem texts of the step kind draft (typed against de/problem/draft.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"draft"> = {
  draft_failed:
    "The draft is not possible with these values: a tilted face would no longer meet its neighbours, the neutral plane is parallel to a chosen face, or the pull direction does not fit it. Choose a smaller angle, another neutral plane or another pull direction.",
  draft_unsupported:
    "These faces cannot be tilted because of their shape, for example a free-form surface or a sphere. That includes faces that join a chosen face smoothly and would be tilted along with it. Choose other faces.",
};

export default texts;
