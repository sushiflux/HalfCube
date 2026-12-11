// English texts the analysis kinds share beyond the first three (typed against de/main/analysis-common.ts).
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"analysis-common"> = {
  analysis: {
    group: {
      faces: "Faces",
      bodies: "Bodies",
      curves: "Curves",
    },
    cutAddedHiding: "{name} added · {hidden} hidden, because only one section is shown at a time",
    cutShownHiding: "{name} shown · {hidden} hidden, because only one section is shown at a time",
    detail: {
      bodies: "Bodies: {count}",
    },
    target: {
      body: "Body",
      noBodies: "There is no body yet.",
    },
    pick: {
      bodies: "Choose bodies",
      noPlane: "That is no plane. Choose an origin plane, a construction plane or a flat face.",
      noDirection: "That has no direction. Choose an axis, a straight edge, a sketch line, a plane or a flat face.",
      noMeshFace: "This is a mesh body. This analysis needs exact faces, and a mesh has only triangles.",
      last: "Something has to stay selected. Click something else first, then this can be deselected.",
      leastTwo: "At least two bodies have to stay selected. Click another one first, then this one can be deselected.",
      geom: "Choose",
    },
    hint: {
      pickBodies: "Click bodies in the view to add them to the target or take them out. Esc ends the choice.",
      pickPlane: "Click a plane or a flat face in the view. Esc ends the choice.",
      pickDirection: "Click an axis, a straight edge, a sketch line or a flat face in the view. Esc ends the choice.",
      unsupported: "This version of {product} does not show this kind of analysis yet. The entry stays in the document.",
    },
    geomMissing: "missing in the model",
    notWhole: "Not a whole number: please enter a number such as 12.",
    flip: "Reverse direction",
    recompute: "Recompute",
  },
};

export default texts;
