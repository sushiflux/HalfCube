// English texts of the analysis kind "interference" (typed against de/main/analysis-interference.ts).
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"analysis-interference"> = {
  analysis: {
    kind: { interference: "Find overlap" },
    kindHint: { interference: "Shows where two bodies take up the same space, and how big the place is" },
    hint: {
      interference:
        "Shows where two bodies take up the same space, such as a lid that is 0.5 mm too wide for its box. Only a check: nothing is cut or moved.",
    },
    interference: {
      // The word an entry is named after: "Overlap 1".
      entry: "Overlap",
      chip: "Overlap {volume} {unit}",
      pairName: "{a} × {b}",
      extent: "Extent X {x} · Y {y} · Z {z} {unit}",
      stopped: "The check was cancelled. “Recompute” starts it again.",
      limit: "Too many pairs of bodies at once: {found} pairs could overlap, at most {allowed} are checked. Select individual bodies instead.",
      showTouching: "Also show bodies that only touch",
      listHeading: "Overlaps",
      listCount: "{count} found",
      explain: "The place is hatched in the view and its size is listed here. An overlap is not always a mistake: a press fit is meant to overlap, for example.",
      choose: "Shows this overlap in the view",
      checking: "Checking …",
      none: "No overlap. The checked bodies take up the same space nowhere; bodies that only touch do not count.",
      tooFew: "Checking needs at least two bodies that are built.",
      summary: "{checked} bodies checked · {candidates} pairs compared more closely",
      touchingHeading: "Only touch",
      touchingNote: "A shared face or edge, but no shared space.",
      failedHeading: "Not checked: pairs",
      failedNote: "The geometry kernel cannot compare these two bodies. Whether they overlap is unknown.",
      skippedHeading: "Not checked: bodies",
      reasonMesh: "A mesh body from a file: it has no exact faces that could be cut",
    },
  },
};

export default texts;
