// What can be seen and clicked of a finished sketch on the sheet. One that only has construction lines or points is not part of the sheet and of nothing that is printed; the
// window still shows it pale, so that it can be found again. Pure functions, in mm of paper.
import type { DrawingSheet, DrawingSheetSketch } from "../../../../document/types.ts";
import { placeOfSketch, sheetSketchMarks } from "../../../../drawing/by-hand/sheet-sketch.ts";
import type { FlatPoint } from "../../../../drawing/curves.ts";
import type { PaperView } from "../../../../drawing/dimension.ts";
import type { SceneBox, SheetInput, SheetScene } from "../../../../drawing/types.ts";
import { sheetPath } from "../sheet-paths.ts";

export interface FinishedSketch {
  readonly id: string;
  readonly sketch: DrawingSheetSketch;
  /** Its number on the sheet, from 1. */
  readonly number: number;
  /** Its lines as one path; "" for one of single points only. */
  readonly d: string;
  readonly box: SceneBox;
  /** "drawn": the sheet shows it; "pale": only the window does; "away": its view cannot show it any more, only its place is marked. */
  readonly shown: "drawn" | "pale" | "away";
  /** The points of a pale one. */
  readonly points: readonly FlatPoint[];
  readonly lost: boolean;
  /** Its dimensions are to be on the sheet, and this many have nothing to draw there, such as a distance of 0. */
  readonly undrawn: number;
}

/** The side of the mark of a sketch that is not drawn. */
const AWAY_MARK = 5;

function boxOf(points: readonly FlatPoint[]): SceneBox {
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Where its curves lie, with the whole of its circles. */
function reach(sketch: DrawingSheetSketch["sketch"], paper: PaperView): SceneBox {
  const at = new Map(sketch.points.map((p) => [p.id, paper.at(p.x, p.y)]));
  const round = sketch.circles.flatMap((c): FlatPoint[] => {
    const m = at.get(c.center), r = c.radius * paper.factor;
    return m ? [{ x: m.x - r, y: m.y - r }, { x: m.x + r, y: m.y + r }] : [];
  });
  return boxOf([...at.values(), ...round]);
}

/** The sketches of the sheet that can be clicked, without the open one. `paperOf`: where a view lies. A sketch on a view that is hidden goes with it. */
export function finishedSketches(sheet: DrawingSheet, scene: SheetScene, input: SheetInput, paperOf: (view: string) => PaperView | null, open?: string): FinishedSketch[] {
  return (sheet.sketches ?? []).flatMap((stored, index): FinishedSketch[] => {
    if (stored.id === open || stored.sketch.points.length === 0) return [];
    // One that is tied to a view lies where the edges of the part are now, not where it was stored.
    const now = input.answers.sketches?.get(stored.id);
    const x = now?.state === "ok" ? { ...stored, sketch: now.sketch } : stored;
    const base = { id: x.id, sketch: x, number: index + 1, undrawn: 0 };
    const own = scene.marks.filter((m) => m.owner.kind === "sheetSketch" && m.owner.id === x.id);
    const place = placeOfSketch(x, scene.height, paperOf);
    if (!place) {
      const view = x.view === undefined ? undefined : scene.views.get(x.view);
      if (!view) return [];
      const box = { x: view.x, y: view.y + view.height - AWAY_MARK, width: AWAY_MARK, height: AWAY_MARK };
      return [{ ...base, d: "", box, shown: "away", points: [], lost: true }];
    }
    const box = reach(x.sketch, place.paper);
    const curves = (marks: typeof own) => sheetPath(marks.flatMap((m) => (m.kind === "stroke" ? m.curves : []))).d;
    const shownNumbers = new Set(own.map((m) => (m.owner.kind === "sheetSketch" ? m.owner.dimension : undefined)));
    const undrawn = x.showDimensions ? x.sketch.constraints.filter((c) => "value" in c && !shownNumbers.has(c.id)).length : 0;
    if (own.length) return [{ ...base, undrawn, d: curves(own), box, shown: "drawn", points: [], lost: own.some((m) => m.owner.kind === "sheetSketch" && m.owner.lost === true) }];
    // Drawn as if its construction lines were lines of the sheet.
    const plain = <T extends { construction?: unknown }>(list: readonly T[]): T[] => list.map(({ construction: _helper, ...c }) => c as T);
    const { sketch, showDimensions: _numbers, ...look } = x;
    const all = { ...sketch, constraints: [], lines: plain(sketch.lines), circles: plain(sketch.circles), ...(sketch.arcs ? { arcs: plain(sketch.arcs) } : {}) };
    const marks = sheetSketchMarks({ ...look, sketch: all }, place, input.format, () => 0).marks;
    return [{ ...base, d: curves([...marks]), box, shown: "pale", points: sketch.points.map((p) => place.paper.at(p.x, p.y)), lost: false }];
  });
}
