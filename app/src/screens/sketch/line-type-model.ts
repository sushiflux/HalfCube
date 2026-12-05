// What the line type choice of the sketch palette shows and does for the selection: which of the selected elements have a line type (lines,
// circles, arcs, ellipses, elliptical arcs, splines, conics, texts; never points, constraints or dimensions), what type they have together, and whether a
// centre line is possible for all of them (only lines can be). Pure functions, tested in Node.
import type { LineType } from "../../model/sketch-linetype.ts";
import type { SketchView } from "../../model/index.ts";

/** The curve lists of a view that hold elements with a line type. */
type CurveLists = Pick<SketchView, "lines" | "circles" | "arcs" | "ellipses" | "ellipseArcs" | "splines" | "conics" | "texts">;

export interface LineTypeChoice {
  /** The selected elements that have a line type, in the order of the selection. */
  ids: string[];
  /** The type they all have, or "mixed". */
  current: LineType | "mixed";
  /** Every one of them is a line, so every type can be set (a centre line is a line only). */
  canCenterline: boolean;
}

/** The line type of every curve of the view by id. */
function typesOf(view: CurveLists): Map<string, { type: LineType; line: boolean }> {
  const out = new Map<string, { type: LineType; line: boolean }>();
  for (const l of view.lines) out.set(l.id, { type: l.role === "centerline" ? "centerline" : l.construction ? "construction" : "normal", line: true });
  for (const list of [view.circles, view.arcs, view.ellipses, view.ellipseArcs, view.splines, view.conics, view.texts] as readonly { id: string; construction: boolean }[][]) {
    for (const e of list) out.set(e.id, { type: e.construction ? "construction" : "normal", line: false });
  }
  return out;
}

/** The line type choice for a selection, or null when no selected element has a line type. */
export function lineTypeChoice(view: CurveLists, selection: readonly string[]): LineTypeChoice | null {
  const types = typesOf(view);
  const chosen = [...new Set(selection)].filter((id) => types.has(id));
  if (chosen.length === 0) return null;
  const all = chosen.map((id) => types.get(id)!);
  const first = all[0]!.type;
  return { ids: chosen, current: all.every((e) => e.type === first) ? first : "mixed", canCenterline: all.every((e) => e.line) };
}
