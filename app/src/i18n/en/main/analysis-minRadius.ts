// English texts of the analysis kind "minRadius" (typed against de/main/analysis-minRadius.ts).
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"analysis-minRadius"> = {
  analysis: {
    kind: { minRadius: "Minimum radius" },
    kindHint: { minRadius: "Shows whether a tool or a nozzle fits into a rounding" },
    hint: {
      minRadius:
        "Shows where a rounding is so tight that a milling cutter or a nozzle does not fit into it: coloured is what is rounded more tightly than the limit. The engine reads the smallest radius from the face itself, also between the points of the mesh.",
    },
    minRadius: {
      side: "Rounding",
      sideBoth: "Both",
      sideConvex: "Raised",
      sideConcave: "Hollow",
      convexWord: "raised",
      concaveWord: "hollow",
      limit: "Limit",
      smallest: "Smallest radius",
      smallestShort: "Smallest radius {radius} ({side})",
      none: "There is no rounding on the chosen side here.",
      below: "That is tighter than the limit of {limit}.",
      notBelow: "Nothing is tighter than the limit of {limit}.",
      exact: "Calculated from the face.",
      refined: "Searched and refined on the free-form face between the points of the mesh.",
      showPlace: "Show place",
      tight: "tighter",
      wide: "wide enough",
      legendLabel: "{name}: radii below {limit} are coloured",
      note: "Coloured is what is rounded more tightly than the limit. The ring in the view lies at the smallest radius.",
    },
  },
};

export default texts;
