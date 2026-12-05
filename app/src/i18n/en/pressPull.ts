// English texts of the command "Drücken/Ziehen" (steps.pressPull.*), typed against de/pressPull.ts.
import type { StepTexts } from "../types.ts";

const pressPull: StepTexts<"pressPull"> = {
  stepName: "Press/Pull{n}",
  pickHint: "Choose a face or a sketch area",
  pickHintKey: "Esc",
  noTarget: "There is no body and no sketch area yet that could be pressed or pulled.",
  otherBody: "This face belongs to another body. Press/Pull works on the faces of one body.",
  faceNotNamed: "This face belongs to the preview and has no name yet. Wait until the preview is done.",
  filletOpened: "This face is a fillet made by “{step}”. The step is open: change its radius there.",
  filletCorner: "This face fills a corner made by “{step}”. The step is open: its shape follows the radii of the edges that meet there.",
  filletNotOpened: "This face is a fillet made by “{step}”. Open the step in the timeline to change its radius.",
  extrudeMissing: "Extrude cannot be started right now. Choose the sketch area and start Extrude yourself.",
};

export default pressPull;
