// English texts the seam of the modifying tools needs on its own (typed against de/sketch/modify.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"modify"> = {
  dim: {
    offset: "Offset",
  },
  shape: {
    trim: "Trim {n}",
    extend: "Extend {n}",
    break: "Break {n}",
    fillet: "Fillet {n}",
    chamfer: "Chamfer {n}",
    blend: "Blend {n}",
    offset: "Offset {n}",
    copy: "Copy {n}",
    ellipseArc: "Elliptical arc {n}",
  },
  element: {
    ellipseArc: "Elliptical arc",
  },
};

export default texts;
