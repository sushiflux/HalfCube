// English texts of the analysis kind "draft" (typed against de/main/analysis-draft.ts).
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"analysis-draft"> = {
  analysis: {
    kind: { draft: "Draft angle" },
    kindHint: { draft: "Shows whether a part can be pulled out of its mould in one direction" },
    hint: {
      draft:
        "Shows whether the part can be pulled out of its mould in the pull direction. A wall exactly along the pull direction has 0° and jams easily; the more draft it has, the more easily it comes loose. A negative angle means that the wall holds the part in the mould.",
    },
    draft: {
      direction: "Pull direction",
      minAngle: "Smallest draft",
      enough: "Enough draft",
      short: "Too little draft",
      against: "Undercut",
      between: "{from} to {to}",
      legendLabel: "{name}: a draft of {angle} or more is enough",
      note: "Coloured by the angle of every place to the pull direction. The arrow shows where the part is pulled out.",
    },
  },
};

export default texts;
