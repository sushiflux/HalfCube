// English text of step_crashed and of the engine restart window that names the step (typed against de/problem/crash.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"crash"> = {
  step_crashed:
    "This step was not computed: the engine crashed on it at the last attempt. Change its values or suppress it; changed values are computed again. “Recompute all” in the “Modify” group tries it again with the old values.",
  crash_building: "The engine crashed while computing the step “{step}”.",
  crash_meshing: "The engine crashed while displaying the body “{body}”, which the step “{step}” made.",
  crash_next:
    "It restarts by itself. The step “{step}” is then not computed again and shows as failed; everything else is built as usual. Change its values or suppress it; changed values are computed again.",
  crash_new_step: "The engine crashed while computing the new step.",
  crash_new_step_next: "It restarts by itself. The new step is not added; your document stays as it was. Try it with other values.",
};

export default texts;
