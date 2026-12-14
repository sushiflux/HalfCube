// English texts of the corner tools (typed against de/sketch/modify-corner.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"modify-corner"> = {
  tools: {
    fillet: "Fillet",
    chamferEqual: "Chamfer (equal legs)",
    chamferDistAngle: "Chamfer (distance and angle)",
    chamferTwoDist: "Chamfer (two distances)",
    blend: "Blend curve"
  },
  prompt: {
    filletPick: "Fillet: click the point where two curves end, or click the two curves one after the other.",
    filletSecond: "Fillet: click the second curve of the corner (on the side that stays).",
    filletRadius: "Type the radius (starts at 10 mm), click more corners, fillet with Enter or a click on empty space.",
    chamferEqualPick: "Chamfer: click the point where two lines end, or click the two lines one after the other.",
    chamferEqualSecond: "Chamfer: click the second line of the corner (on the side that stays).",
    chamferEqualValues: "Type the length (starts at 10 mm), click more corners, chamfer with Enter or a click on empty space.",
    chamferDistAnglePick: "Chamfer: click the line the distance is measured on first, then the second line of the corner.",
    chamferDistAngleSecond: "Chamfer: click the second line of the corner (on the side that stays).",
    chamferDistAngleValues: "Type the distance (starts at 10 mm), Tab for the angle (starts at 45°), chamfer with Enter or a click on empty space.",
    chamferTwoDistPick: "Chamfer: click the line the first distance is measured on first, then the second line of the corner.",
    chamferTwoDistSecond: "Chamfer: click the second line of the corner (on the side that stays).",
    chamferTwoDistValues: "Type the first distance (starts at 10 mm), Tab for the second, chamfer with Enter or a click on empty space.",
    blendFirst: "Blend curve: click the first curve near the end that is to be joined.",
    blendSecond: "Blend curve: click the second curve near its end."
  },
  typed: {
    filletRadius: "Corner radius",
    chamferDistance: "Distance",
    chamferDistance2: "Distance 2",
    chamferAngle: "Angle"
  },
  limit: {
    group: "Largest corner radius",
    corner: "Corner {n} limits",
    none: "this corner cannot be rounded"
  },
  reject: {
    filletTitle: "Fillet not possible",
    filletLead: "The fillet was not made, the sketch stays as it was.",
    chamferEqualTitle: "Chamfer not possible",
    chamferEqualLead: "The chamfer was not made, the sketch stays as it was.",
    chamferDistAngleTitle: "Chamfer not possible",
    chamferDistAngleLead: "The chamfer was not made, the sketch stays as it was.",
    chamferTwoDistTitle: "Chamfer not possible",
    chamferTwoDistLead: "The chamfer was not made, the sketch stays as it was.",
    blendTitle: "Blend curve not possible",
    blendLead: "The blend curve was not made, the sketch stays as it was."
  }
};

export default texts;
