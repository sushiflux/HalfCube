// English problem texts of the step kind remove (typed against de/problem/remove.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"remove"> = {
  body_ended:
    "An earlier step already took this body out of the result ({refs}): it was removed, or used up as a tool body by Combine. There is nothing left for this step to work on. Choose another body or take back the earlier step.",
};

export default texts;
