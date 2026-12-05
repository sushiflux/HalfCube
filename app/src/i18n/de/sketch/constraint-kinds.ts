// German names of the constraint tools, put into sketch.tools of the catalogue
// (i18n/core.ts, mergeTexts). The eight older tools are named in de.ts. English has to match this shape exactly (en/sketch/constraint-kinds.ts is
// typed against it). The names of the kinds in the timeline (main.timeline.constraints.curvature, .polygon) are in de/main/constraint-kinds.ts.
const texts = {
  tools: {
    tangent: "Tangential",
    midpoint: "Mittelpunkt",
    concentric: "Konzentrisch",
    collinear: "Kollinear",
    symmetric: "Symmetrie",
    curvature: "Krümmung",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    "constraint-kinds": typeof texts;
  }
}
