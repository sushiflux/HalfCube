// English texts of the line, rectangle and circle variants and of the line type choice of the sketch palette (typed against
// de/sketch/draw-lines.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"draw-lines"> = {
  tools: {
    centerline: "Centre line",
    lineMidpoint: "Line from the centre",
    rectangle3p: "Rectangle by 3 points",
    rectangleCenter: "Rectangle from the centre",
    circle2p: "Circle by 2 points",
    circle3p: "Circle by 3 points",
    circleTan2: "Circle by 2 tangents",
    circleTan3: "Circle by 3 tangents",
  },
  prompt: {
    centerlineStart: "Centre line: place the start point.",
    centerlineEnd: "Place the end point or type length and angle.",
    lineMidpointStart: "Line from the centre: place the centre.",
    lineMidpointEnd: "Place one end or type the length; the other end lies opposite, mirrored.",
    rectangle3pStart: "Rectangle by 3 points: place the start of the first edge.",
    rectangle3pEdge: "Place the end of the first edge or type the length.",
    rectangle3pWidth: "Click to set the width, or type it.",
    rectangleCenterStart: "Rectangle from the centre: place the centre.",
    rectangleCenterCorner: "Place a corner or type width and height.",
    circle2pFirst: "Circle by 2 points: place the first point of the diameter.",
    circle2pSecond: "Place the second point or type the diameter.",
    circle3pFirst: "Circle by 3 points: place the first point.",
    circle3pSecond: "Place the second point.",
    circle3pThird: "Place the third point. The three points must not lie on one line.",
    circleTan2First: "Circle by 2 tangents: click the first line, circle or arc.",
    circleTan2Second: "Click the second line, circle or arc.",
    circleTan2Radius: "Set the radius with the mouse or type it.",
    circleTan3First: "Circle by 3 tangents: click the first line, circle or arc.",
    circleTan3Second: "Click the second line, circle or arc.",
    circleTan3Third: "Click the third line, circle or arc.",
  },
  typed: {
    circleRadius: "Radius",
  },
  reject: {
    centerlineTitle: "Centre line not applied",
    centerlineLead: "The centre line was not applied, the sketch stays unchanged.",
    lineMidpointTitle: "Line not applied",
    lineMidpointLead: "The line from the centre was not applied, the sketch stays unchanged.",
    rectangle3pTitle: "Rectangle not applied",
    rectangle3pLead: "The rectangle by 3 points was not applied, the sketch stays unchanged.",
    rectangleCenterTitle: "Rectangle not applied",
    rectangleCenterLead: "The rectangle from the centre was not applied, the sketch stays unchanged.",
    circle2pTitle: "Circle not applied",
    circle2pLead: "The circle by 2 points was not applied, the sketch stays unchanged.",
    circle3pTitle: "Circle not applied",
    circle3pLead: "The circle by 3 points was not applied, the sketch stays unchanged.",
    circleTan2Title: "Circle not applied",
    circleTan2Lead: "The circle by 2 tangents was not applied, the sketch stays unchanged.",
    circleTan3Title: "Circle not applied",
    circleTan3Lead: "The circle by 3 tangents was not applied, the sketch stays unchanged.",
  },
  palette: {
    lineType: "Line type",
    lineTypeNormal: "Normal",
    lineTypeConstruction: "Construction line",
    lineTypeCenterline: "Centre line",
    lineTypeOnlyLines: "Only lines can be centre lines.",
    lineTypeFailed: "Line type not changed",
  },
};

export default texts;
