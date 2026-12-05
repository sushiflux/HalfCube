// English texts of the step kind "constructionPoint" (steps.constructionPoint.*); the shape is the German one (de/constructionPoint.ts).
import type { StepTexts } from "../types.ts";

const constructionPoint: StepTexts<"constructionPoint"> = {
  title: "Construction point",
  defaultName: "Point{n}",
  toolVertex: "Point at corner",
  toolVertexTip: "Point at corner: a construction point at the corner of a body",
  close: "Close the “{title}” window",
  vertex: "Corner",
  noVertex: "No corner chosen",
  vertexTip: "Click another corner in the view to switch to it.",
  hintVertex: "Click the corner of a body.",
  ready: "The point is computed. Click OK to create it.",
  pending: "Computing the point …",
  notBefore: "The chosen corner is only made by this step or a later one. Choose one from an earlier step.",
  wrongKind: "That is not a corner. Choose the corner of a body.",
  noBody: "There is no body yet whose corner could become a point.",
  failedTitle: "Point not created",
  failedEditTitle: "Point not changed",
  engineText: "The engine did not answer. Your input is kept, and the preview comes back by itself after the restart.",
};

export default constructionPoint;
