// English texts of the step kind "rib" (steps.rib.*); the shape is the German one (de/rib.ts).
import type { StepTexts } from "../types.ts";

const rib: StepTexts<"rib"> = {
  title: "Rib",
  toolLabel: "Rib",
  toolTip: "Rib: a wall along open curves or edges that grows until it meets the body and is joined to it",
  dialogLabel: "Rib",
  close: "Close the “Rib” window",
  stepName: "Rib{n}",
  curvesHint: "The curves make one chain and become one wall.",
};

export default rib;
