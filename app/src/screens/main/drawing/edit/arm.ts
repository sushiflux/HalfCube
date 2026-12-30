// The two parts of a section with a bend. Each is seen its own way and lies beside the other in one picture: a dimension belongs to one of them, and what is picked
// and placed there is measured and drawn as that part is seen. Pure functions.
import { armAt, armPaper, type Arm } from "../../../../drawing/bend.ts";
import type { PaperView } from "../../../../drawing/dimension.ts";
import { frameOf } from "../../../../drawing/frames.ts";
import type { SheetInput, SheetScene } from "../../../../drawing/types.ts";
import type { MeasuredView } from "../../../../drawing/viewspace.ts";
import { looksOf, viewOnPaper, type PaperEdge } from "./sheet-geometry.ts";

/** A line lies in one part as a whole: the middle of its points says which. */
function middleOf(edge: PaperEdge): { x: number; y: number } {
  const points = edge.curves.flatMap((c) => (c.kind === "line" || c.kind === "arc" || c.kind === "ellipseArc" ? [c.start, c.end] : c.kind === "circle" || c.kind === "ellipse" ? [c.center] : c.kind === "spline" ? [...c.poles] : [c.at]));
  const n = points.length || 1;
  return { x: points.reduce((s, p) => s + p.x, 0) / n, y: points.reduce((s, p) => s + p.y, 0) / n };
}

/** The part a picked line lies in; undefined: its view has no bend. */
export function armOfEdge(input: SheetInput, scene: SheetScene, edge: PaperEdge): Arm | undefined {
  const join = input.answers.bends?.get(edge.view);
  const frame = join && frameOf(input, scene, edge.view);
  return join && frame ? armAt(join, frame.papers.model.from(middleOf(edge))) : undefined;
}

/** How a view looks at the model in one of its parts. */
export function looksOfArm(input: SheetInput, view: string, arm: Arm | undefined): MeasuredView {
  return (arm === "second" ? input.answers.bends?.get(view)?.second : undefined) ?? looksOf(input.sheet.views, view);
}

/** The view on the paper as one of its parts is seen. */
export function paperOfArm(scene: SheetScene, input: SheetInput, view: string, arm: Arm | undefined): PaperView | null {
  const join = arm === "second" ? input.answers.bends?.get(view) : undefined;
  if (!join) return viewOnPaper(scene, input, view);
  const frame = frameOf(input, scene, view);
  return frame ? armPaper(frame.papers.model, join, "second") : null;
}
