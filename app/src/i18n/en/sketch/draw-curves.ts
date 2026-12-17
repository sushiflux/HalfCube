// English texts of the tools that draw an ellipse, splines, a conic curve and a point (typed against de/sketch/draw-curves.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"draw-curves"> = {
  tools: {
    ellipse: "Ellipse",
    splineFit: "Fit point spline",
    splineCtrl: "Control point spline",
    conic: "Conic",
    point: "Point",
  },
  prompt: {
    ellipseCentre: "Ellipse: place the centre.",
    ellipseAxis: "Place the end of the first axis or type the first radius.",
    ellipseAcross: "Set the radius of the second axis with the mouse or type it. If it is larger than the first, the major axis turns.",
    splineFitFirst: "Fit point spline: place the first point.",
    splineFitNext: "Place the next point. Double-click or Enter finishes the spline, Esc discards it.",
    splineFitClose: "Place the next point. Click the first point to close the spline; double-click or Enter finishes it open, Esc discards it.",
    splineFitClosing: "Click to close the spline: it runs on smoothly through the first point and has no ends.",
    splineCtrlFirst: "Control point spline: place the first control point.",
    splineCtrlNext: "Place the next control point (at least three). Double-click or Enter finishes the spline, Esc discards it.",
    splineCtrlClose: "Place the next control point. Click the first one to close the spline; double-click or Enter finishes it open, Esc discards it.",
    splineCtrlClosing: "Click to close the spline: it runs smoothly all round and has no ends.",
    conicStart: "Conic: place the start point.",
    conicEnd: "Place the end point.",
    conicApex: "Place the apex where the tangents of the start and the end meet.",
    conicThrough: "Place a point the curve passes through. It sets the bulge: halfway gives a parabola.",
    pointPlace: "Point: click where it goes.",
  },
  splineEnds: {
    close: "Close spline",
    closeHint: "The curve runs on smoothly from the last point to the first. It then has no ends.",
    open: "Open spline",
    openHint: "The curve ends at its last point again. The piece from there to the first point goes.",
  },
  typed: {
    radius1: "Radius 1",
    radius2: "Radius 2",
  },
  reject: {
    ellipseTitle: "Ellipse not applied",
    ellipseLead: "The ellipse was not applied, the sketch stays unchanged.",
    splineFitTitle: "Spline not applied",
    splineFitLead: "The spline was not applied, the sketch stays unchanged.",
    splineCtrlTitle: "Spline not applied",
    splineCtrlLead: "The spline was not applied, the sketch stays unchanged.",
    conicTitle: "Conic not applied",
    conicLead: "The conic was not applied, the sketch stays unchanged.",
    pointTitle: "Point not applied",
    pointLead: "The point was not applied, the sketch stays unchanged.",
  },
};

export default texts;
