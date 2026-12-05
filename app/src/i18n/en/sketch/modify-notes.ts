// English texts of the notes a modification hands back after it was made (typed against de/sketch/modify-notes.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"modify-notes"> = {
  notice: {
    modifyDropped: "Removed: {list}",
    offsetOpen: "Contour not closed: at a corner next to an approximated curve the copies do not meet.",
  },
  dropped: {
    separator: ", ",
  },
};

export default texts;
