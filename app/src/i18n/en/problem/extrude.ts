// English problem texts of the step kind extrude (typed against de/problem/extrude.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"extrude"> = {
  extrude_too_many_touching:
    "{regions} of the chosen areas hang together; one extrusion joins at most {allowed} areas that touch each other. Spread them over several extrusions, or remove the lines between them. Areas that do not touch do not count here.",
};

export default texts;
