// English texts of the analysis kind "isocurves" (typed against de/main/analysis-isocurves.ts).
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"analysis-isocurves"> = {
  analysis: {
    kind: { isocurves: "Isocurves" },
    kindHint: { isocurves: "Lines in the two directions of a face: show how evenly it runs and where holes and edges end it" },
    hint: {
      isocurves:
        "The lines follow the face in two directions, like a grid laid on it. Where they move together or apart, the face is squeezed or stretched there. They end exactly at holes and edges.",
    },
    isocurve: {
      count: "Lines per direction",
      colours: "Directions",
      alongU: "First",
      alongV: "Second",
      failedOne: "One line is missing, wholly or in part, because it could not be computed. The others are right.",
      failedMany: "{count} lines are missing, wholly or in part, because they could not be computed. The others are right.",
    },
  },
};

export default texts;
