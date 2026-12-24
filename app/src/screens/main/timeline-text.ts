// The words of the timeline's inner steps: the names the sketch itself shows (Rechteck 1, Linie 3, d3 · 40 mm), never an internal id.
// One object holds for one language and one setting of the document units; the lists of inner steps are kept per object (sub-steps.ts).
import type { DocumentSettings, SketchData } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { constraintLabel, describeSketchData, dimensionLabel, type DescribedSketch } from "../sketch/describe.ts";
import { shapeName } from "../sketch/shape-name.ts";
import type { TimelineText } from "./timeline-model.ts";

export function createTimelineText(t: Translate, decimalComma: boolean, settings: DocumentSettings): TimelineText {
  // The names of the shapes and forms of a sketch are worked out once, not again for each of its constraints.
  const described = new WeakMap<SketchData, DescribedSketch>();
  const describe = (sketch: SketchData): DescribedSketch => {
    let result = described.get(sketch);
    if (!result) described.set(sketch, (result = describeSketchData(sketch)));
    return result;
  };
  return {
    line: t("main.timeline.subLine"),
    rectangle: t("main.timeline.subRectangle"),
    construction: t("main.timeline.subConstruction"),
    circle: t("main.timeline.subCircle"),
    shape: (kind, number) => shapeName(t, { kind, number }),
    constructionNamed: (name) => t("main.timeline.subConstructionNamed", { name }),
    dimension: (d) => dimensionLabel(t, d, decimalComma, settings),
    constraint: (sketch, kind, refs) => constraintLabel(t, describe(sketch), kind, refs),
  };
}
