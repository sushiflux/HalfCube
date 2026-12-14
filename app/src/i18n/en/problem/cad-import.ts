// English problem texts of the base step (typed against de/problem/cad-import.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"cad-import"> = {
  shape_missing: "The shape file of this base step is no longer in the program. Open the project again or import the file once more.",
  import_invalid: "The check finds faults in bodies of this base step as they are in the file ({refs}). Nothing was repaired; steps on these bodies may fail.",
};

export default texts;
