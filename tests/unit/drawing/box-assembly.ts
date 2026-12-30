// Assemblies of boards and blocks for the tests of the parts list and its numbers: the views with their hidden edges removed, the places where drawing.spots would see a
// body and the answer of drawing.parts, all worked out from the boxes alone, in the form of the protocol. Test help only.
import type { Drawing, DrawingSheet, DrawingView, Vec3 } from "../../../app/src/document/types.ts";
import { placeBalloons, spotsByEntry, type BalloonView } from "../../../app/src/drawing/balloons.ts";
import { viewOnPaper } from "../../../app/src/drawing/callouts.ts";
import type { ViewLine, ViewLines } from "../../../app/src/drawing/curves.ts";
import { roomOf } from "../../../app/src/drawing/layout.ts";
import { equalBodies, listRows, makeParts, type ListRow, type PartBody } from "../../../app/src/drawing/parts.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import type { SheetScene, ShownBody } from "../../../app/src/drawing/types.ts";
import { basisOf, toView } from "../../../app/src/drawing/viewspace.ts";
import type { DrawingEqualBody, DrawingSpot } from "../../../app/src/engine/generated/protocol.ts";
import { counter, drawingOf, format, measure, words } from "./sheet-helpers.ts";

export interface Box {
  readonly name: string;
  readonly material: string;
  readonly min: Vec3;
  readonly max: Vec3;
}

export const box = (name: string, material: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Box => ({ name, material, min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } });

/** A side table: a top, four legs, two long and two short aprons and a shelf. */
export function sideTable(): Box[] {
  const leg = (x: number, y: number) => box("Bein", "Buche massiv", x, x + 50, y, y + 50, 0, 698);
  return [
    box("Platte", "Buche massiv", 0, 800, 0, 500, 698, 720),
    leg(30, 30), leg(720, 30), leg(30, 420), leg(720, 420),
    box("Zarge lang", "Buche massiv", 80, 720, 40, 59, 618, 698),
    box("Zarge lang", "Buche massiv", 80, 720, 441, 460, 618, 698),
    box("Zarge kurz", "Buche massiv", 40, 59, 80, 420, 618, 698),
    box("Zarge kurz", "Buche massiv", 741, 760, 80, 420, 618, 698),
    box("Ablagebrett", "Multiplex Birke", 80, 720, 80, 420, 205, 220),
  ];
}

export type ProjectedKind = "top" | "front" | "left" | "pictorial";

/** Whether the ray from a point towards the eye runs into one of the boxes. */
function covered(boxes: readonly Box[], p: Vec3, towards: Vec3): boolean {
  return boxes.some(({ min, max }) => {
    let from = 1e-3, to = Infinity;
    for (const axis of ["x", "y", "z"] as const) {
      const d = towards[axis];
      if (Math.abs(d) < 1e-12) {
        if (p[axis] <= min[axis] + 1e-6 || p[axis] >= max[axis] - 1e-6) return false;
        continue;
      }
      const a = (min[axis] - p[axis]) / d, b = (max[axis] - p[axis]) / d;
      from = Math.max(from, Math.min(a, b));
      to = Math.min(to, Math.max(a, b));
    }
    return to - from > 1e-3;
  });
}

const CORNER_BITS = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]] as const;
const cornerOf = ({ min, max }: Box, i: number): Vec3 => ({ x: i & 1 ? max.x : min.x, y: i & 2 ? max.y : min.y, z: i & 4 ? max.z : min.z });
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
const STEPS = 120;

/** The seen edges of the boxes in a view. */
export function viewLines(boxes: readonly Box[], kind: ProjectedKind): ViewLines {
  const basis = basisOf(kind);
  const lines: ViewLine[] = [];
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
  boxes.forEach((b, entry) => {
    CORNER_BITS.forEach(([i, k], edge) => {
      const a = cornerOf(b, i), c = cornerOf(b, k);
      let start: number | undefined;
      for (let s = 0; s <= STEPS; s++) {
        const seen = s < STEPS && !covered(boxes, lerp(a, c, (s + 0.5) / STEPS), basis.towards);
        if (seen) start ??= s;
        else if (start !== undefined) {
          const p = toView(basis, lerp(a, c, start / STEPS)), q = toView(basis, lerp(a, c, s / STEPS));
          start = undefined;
          if (Math.hypot(p.u - q.u, p.v - q.v) < 1e-6) continue;
          lines.push({ curve: { kind: "line", start: { x: p.u, y: p.v }, end: { x: q.u, y: q.v } }, class: "sharp", visible: true, entry, name: `e${edge}` });
        }
      }
    });
    for (let i = 0; i < 8; i++) {
      const p = toView(basis, cornerOf(b, i));
      [minU, minV, maxU, maxV] = [Math.min(minU, p.u), Math.min(minV, p.v), Math.max(maxU, p.u), Math.max(maxV, p.v)];
    }
  });
  return { trust: "exact", doubts: [], leftOut: [], box: { minU, minV, maxU, maxV }, lines };
}

/** What drawing.spots would say: a seen place of a face that looks at the eye, as near its middle as there is one. */
export function spotsOf(boxes: readonly Box[], kind: ProjectedKind, of: readonly number[]): DrawingSpot[] {
  const basis = basisOf(kind);
  const grid = [0.5, 0.3, 0.7, 0.15, 0.85, 0.05, 0.95];
  return of.map((entry): DrawingSpot => {
    const b = boxes[entry]!;
    for (const axis of ["z", "y", "x"] as const) {
      const way = basis.towards[axis];
      if (Math.abs(way) < 1e-9) continue;
      const [first, second] = (["x", "y", "z"] as const).filter((a) => a !== axis) as ["x" | "y" | "z", "x" | "y" | "z"];
      for (const s of grid) {
        for (const t of grid) {
          const p = { x: 0, y: 0, z: 0 };
          p[axis] = way > 0 ? b.max[axis] : b.min[axis];
          p[first] = b.min[first] + (b.max[first] - b.min[first]) * s;
          p[second] = b.min[second] + (b.max[second] - b.min[second]) * t;
          if (covered(boxes, p, basis.towards)) continue;
          const at = toView(basis, p);
          return { state: "seen", u: at.u, v: at.v };
        }
      }
    }
    return { state: "hidden" };
  });
}

export const bodiesOf = (boxes: readonly Box[]): ShownBody[] => boxes.map((b, i) => ({ body: `b${i + 1}`, path: [], name: b.name }));

export const partBodiesOf = (boxes: readonly Box[]): PartBody[] => boxes.map((b, i) => ({ id: `b${i + 1}`, name: b.name, material: b.material, materialName: b.material, places: 1 }));

/** What drawing.parts would say: boards of the same three sizes are equal. */
export function partsAnswer(boxes: readonly Box[]): DrawingEqualBody[] {
  const sizes = boxes.map((b) => [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z].sort((p, q) => q - p));
  return boxes.map((_, i) => {
    const [length, width, thickness] = sizes[i] as [number, number, number];
    const same = sizes.findIndex((s) => s.join() === sizes[i]!.join());
    return { body: `b${i + 1}`, meshKey: `k${i + 1}`, same, size: { kind: "board", length, width, thickness } };
  });
}

export const equalOf = (boxes: readonly Box[]) => equalBodies(boxes.map((_, i) => `b${i + 1}`), partsAnswer(boxes));

export function rowsOf(boxes: readonly Box[]): { rows: readonly ListRow[]; parts: ReturnType<typeof makeParts> } {
  let n = 100;
  const parts = makeParts(partBodiesOf(boxes), equalOf(boxes), () => `z${++n}`);
  return { parts, rows: listRows({ parts: parts ?? [], bodies: partBodiesOf(boxes), equal: equalOf(boxes) }).rows };
}

const view = (id: string, kind: DrawingView["kind"]): DrawingView => ({ id, kind, shown: [], omitted: [], sight: [] });

export interface Assembly {
  readonly boxes: readonly Box[];
  readonly bodies: readonly ShownBody[];
  readonly drawing: Drawing;
  readonly sheet: DrawingSheet;
  readonly scene: SheetScene;
  readonly rows: readonly ListRow[];
  readonly views: readonly BalloonView[];
  readonly room: ReturnType<typeof roomOf>;
}

/** A sheet with a pictorial, a front and a left view of the boxes, built by the program, with the views ready for numbers. */
export function assembly(boxes: readonly Box[], paper: DrawingSheet["paper"] = "A3", landscape = true, kinds: readonly ProjectedKind[] = ["pictorial", "front", "left"]): Assembly {
  const bodies = bodiesOf(boxes);
  const sheet: DrawingSheet = { id: "z1", paper, landscape, views: kinds.map((k, i) => view(`z${i + 2}`, k)), dimensions: [], title: {}, notes: [] };
  const lines = new Map(sheet.views.map((v) => [v.id, viewLines(boxes, v.kind as ProjectedKind)]));
  const drawing = drawingOf(sheet);
  const scene = buildScene({ drawing, sheet, projection: "first", answers: { bodies, views: lines, anchors: new Map() }, defaults: { title: "Beistelltisch", material: "Buche massiv, Multiplex Birke" }, words, format, measure });
  const { rows } = rowsOf(boxes);
  const all = boxes.map((_, i) => i);
  const views = sheet.views.map((v): BalloonView => ({ id: v.id, paper: viewOnPaper(scene, v.id, lines.get(v.id)), lines: lines.get(v.id), spots: spotsByEntry(all, spotsOf(boxes, v.kind as ProjectedKind, all)) }));
  return { boxes, bodies, drawing, sheet, scene, rows, views, room: roomOf(paper, landscape, 0, 0) };
}

export function numbersFor(a: Assembly) {
  const newId = counter();
  return placeBalloons({ rows: a.rows, bodies: a.bodies, views: a.views, scene: a.scene, room: a.room, measure, kept: [], newId: () => `z9${newId().slice(1)}` });
}
