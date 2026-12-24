// English texts of taking over the shape of another part into a sketch (typed against de/sketch/foreign-copy.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"foreign-copy"> = {
  prompt: {
    projectForeign: "Another part: a click takes its outline over as a fixed copy.",
  },
  notice: {
    foreignCopied: "Taken over as a copy. If the other part changes, the copy does not follow.",
    foreignNoBody: "Only edges and faces of another part can be taken over. Switch off “Whole body”.",
  },
};

export default texts;
