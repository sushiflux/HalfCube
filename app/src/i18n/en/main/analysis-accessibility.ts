// English texts of the analysis kind "accessibility" (typed against de/main/analysis-accessibility.ts).
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"analysis-accessibility"> = {
  analysis: {
    kind: { accessibility: "Accessibility" },
    kindHint: { accessibility: "Shows what a straight tool can reach from a direction" },
    hint: {
      accessibility:
        "Shows which places a straight tool, for example a milling cutter or a screwdriver, can reach from the chosen direction. Only straight lines are traced, not the thickness of the tool.",
    },
    access: {
      direction: "Direction",
      free: "Reachable",
      covered: "Hidden",
      share: "Share of the area",
      note: "From the chosen direction, straight lines only. The thickness of the tool does not count.",
      legendLabel: "{name}: {free} reachable, {covered} hidden",
      legendLabelPlain: "{name}: reachable and hidden",
    },
  },
};

export default texts;
