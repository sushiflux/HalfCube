// English texts of the exploded view (steps.explode.*). The shape is the German one (de/explode.ts).
import type { StepTexts } from "../types.ts";

const explode: StepTexts<"explode"> = {
  title: "Exploded view",
  buttonTip: "Exploded view · pulls everything apart to look at it",
  buttonOnTip: "Exploded view · on, click to push everything together again",
  buttonBusy: "Exploded view · not while a sketch or a function is open",
  viewOnly: "Only for looking: everything stays built as it is.",
  slider: "How far apart",
  sliderValue: "{value} percent",
  percent: "Exploded view in percent",
  percentEmpty: "Enter a number from 0 to 100.",
  percentNotNumber: "Only a number, for example 60.",
  percentRange: "Only from 0 to 100 %.",
  lines: "Guide lines",
  linesTip: "Dashed lines show where each part belongs",
  depth: "How much comes apart",
  depthOne: "One level",
  depthOneTip: "Only the topmost parts come apart, each one stays whole",
  depthAll: "All",
  depthAllTip: "Every part and every body goes its own way",
  reset: "Reset",
  resetTip: "Takes away everything you dragged further by hand",
  resetNone: "Nothing has been dragged by hand",
  handles: "Arrows for dragging the chosen part further",
  offset: "Dragged by hand along {axis}",
  status: "Exploded view {value} % · view only",
  nothing: "There is nothing to pull apart here: it takes at least two bodies.",
  fixed: "“{name}” is fixed and stays where it is. You can drag its bodies one by one: click the part once more.",
  dragged: "“{name}” dragged further by hand. Ctrl+Z takes it back.",
  draggedWith: "“{name}” dragged further by hand. What is attached to it comes along. Ctrl+Z takes it back.",
  tooFar: "It cannot go that far. Drag it less far.",
  resetDone: "Everything is back where the exploded view puts it. Ctrl+Z brings back what you dragged.",
  pasteClosed: "You cannot paste in the exploded view. Push it together with Esc first.",
};

export default explode;
