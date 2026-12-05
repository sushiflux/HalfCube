// English texts of the tools that move, copy and scale (typed against de/sketch/modify-transform.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"modify-transform"> = {
  tools: {
    move: "Move / Copy",
    scale: "Scale",
  },
  prompt: {
    moveChoose: "Move: choose what to move, then click on empty space.",
    moveBase: "Set the base point to move and turn from.",
    moveValues: "Point out the shift with the mouse; type the length, direction and turn. Click or Enter makes the change.",
    scaleChoose: "Scale: choose what to scale, then click on empty space.",
    scaleBase: "Set the base point that stays where it is.",
    scaleValues: "Point out the factor with the mouse or type it. Click or Enter scales.",
  },
  typed: {
    moveLength: "Shift",
    moveDirection: "Direction",
    moveTurn: "Turn",
    scaleFactor: "Factor",
  },
  transform: {
    copy: "Make a copy",
  },
  reject: {
    moveTitle: "Cannot move",
    moveLead: "The selection was not moved, the sketch stays as it was.",
    scaleTitle: "Cannot scale",
    scaleLead: "The selection was not scaled, the sketch stays as it was.",
  },
};

export default texts;
