// English texts of the step kind "web" (steps.web.*); the shape is the German one (de/web.ts).
import type { StepTexts } from "../types.ts";

const web: StepTexts<"web"> = {
  title: "Web",
  toolLabel: "Web",
  toolTip: "Web: one wall along each chosen curve or edge, each growing until it meets the body and is joined to it",
  dialogLabel: "Web",
  close: "Close the “Web” window",
  stepName: "Web{n}",
  curvesHint: "Each curve becomes its own wall; the curves need not make a chain.",
};

export default web;
