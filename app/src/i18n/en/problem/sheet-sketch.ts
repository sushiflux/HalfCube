// English texts for what a sketch on a sheet of a drawing cannot hold and which views cannot carry one (typed against de/problem/sheet-sketch.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"sheet-sketch"> = {
  sheet_sketch_elements: "The sketch would have {sheetElements} points and lines. On a sheet there can be at most {allowed}. Delete something, or start a second sketch.",
  sheet_sketch_constraints: "The sketch would have {sheetConstraints} constraints and dimensions. On a sheet there can be at most {allowed}. Delete something, or start a second sketch.",
  sheet_sketch_sheet_full: "Too much on this sheet is tied to the part already: at most {allowed} references are possible, and dimensions and other sketches count too. Delete something, or use a second sheet.",
  sheet_sketch_drawing_full: "Too much in this drawing is tied to the part already: at most {allowed} references are possible on all sheets together. Delete something, or start a second drawing.",
  sheet_sketch_formula: "A sketch on a sheet takes plain numbers only, no formulas. Enter the result.",
  sheet_sketch_extent: "The sketch would reach {extent} far. On a sheet it can reach at most {allowed}.",
  sheet_sketch_other: "This is not possible in a sketch on a sheet. It has lines, circles and arcs with their usual constraints and dimensions.",
  sheet_sketch_on_pictorial: "A pictorial view cannot carry a sketch, because lengths look shorter in it. Use a straight view such as the top view.",
  sheet_sketch_on_exploded: "An exploded view cannot carry a sketch. Use a straight view such as the top view.",
  sheet_sketch_on_shortened: "A shortened view cannot carry a sketch, because a piece of the part is left out. Show the whole view first.",
  sheet_sketch_on_bent: "A section with a bend cannot carry a sketch. Use a straight section or another view.",
  sheet_sketch_edges_left_out: "This view has {count} edges and corners, too many to choose from. The sketch can only be attached to those it uses already.",
};

export default texts;
