// The line type of existing elements: normal, construction (belongs to no profile) or centre line (a construction line drawn dash-dot).
// Changing it adds no step and no undo step of its own beyond the edit; it is a property of the element, like a dragged point.
//
// A source and its copies (mirror images and pattern copies, sketch-relations.ts copyGroups) have one line type: the engine refuses a pattern
// whose copy of a centre line is no centre line, and a mirror image that differs from its source would be a puzzle in the drawing too. So
// the type is set on the whole group, wherever in it the element is that was named.
import { curveElements, KIND_OF_LIST, type CurveList } from "../document/sketch-elements.ts";
import type { SketchData } from "../document/types.ts";
import { copyGroups } from "./sketch-relations.ts";
import { Invalid } from "./sketch-shape.ts";

export type LineType = "normal" | "construction" | "centerline";
export const LINE_TYPES: readonly LineType[] = ["normal", "construction", "centerline"];

/**
 * The sketch with the line type set on the named elements (lines, circles, arcs, ellipses, splines, conics and texts have one; points,
 * constraints and patterns have not). A centre line is a line only. The copies of a named element and the source it is a copy of change with
 * it (see above). Elements that have the type already stay the very same object; the sketch itself is returned when nothing changes. Throws
 * Invalid for an id that has no line type, naming it.
 */
export function withLineType(s: SketchData, ids: readonly string[], type: LineType): SketchData {
  const wanted = new Set(ids);
  if (wanted.size === 0) throw new Invalid("Name at least one element to change the line type of.");
  const curves = new Map(curveElements(s).map((c) => [c.id, c]));
  for (const id of wanted) {
    const c = curves.get(id);
    if (!c) throw new Invalid(`"${id}" is no line or curve of the open sketch, so it has no line type.`);
    if (type === "centerline" && c.kind !== "line") throw new Invalid(`Only a line can be a centre line; "${id}" is not a line.`, "centerlineNotLine");
  }
  // The whole group of every named curve: the engine ties a copy to its source, so they are changed together.
  for (const group of copyGroups(s)) if (group.some((id) => wanted.has(id))) for (const id of group) wanted.add(id);
  if (type === "centerline") {
    for (const id of wanted) if (curves.get(id)?.kind !== "line") throw new Invalid(`Only a line can be a centre line; "${id}" is not a line.`, "centerlineNotLine");
  }
  let changed = false;
  const next: SketchData = { ...s };
  for (const list of Object.keys(KIND_OF_LIST) as CurveList[]) {
    const old = s[list] as readonly { id: string; construction: boolean; role?: "centerline" }[] | undefined;
    if (!old?.some((e) => wanted.has(e.id))) continue;
    (next as unknown as Record<string, unknown>)[list] = old.map((e) => {
      if (!wanted.has(e.id)) return e;
      const construction = type !== "normal";
      const role = type === "centerline" ? "centerline" : undefined;
      if (e.construction === construction && e.role === role) return e;
      changed = true;
      const { role: _old, ...rest } = e;
      return { ...rest, construction, ...(role ? { role } : {}) };
    });
  }
  return changed ? next : s;
}
