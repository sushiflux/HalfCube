// English texts of the analysis kind "environmentMap" (typed against de/main/analysis-environmentMap.ts).
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"analysis-environmentMap"> = {
  analysis: {
    kind: { environmentMap: "Environment map" },
    kindHint: { environmentMap: "Mirrors a room on the faces: dents and breaks distort the reflection" },
    hint: {
      environmentMap:
        "The faces mirror a room that stays where it is in space. Where the reflection jumps or bends, the face has a break or a dent. The picture shows objects instead of stripes and suits the overall impression of a shape.",
    },
    envMap: {
      environment: "Environment",
      room: "Room",
      roomNote: "The same room as the environment light in the graphics settings",
    },
  },
};

export default texts;
